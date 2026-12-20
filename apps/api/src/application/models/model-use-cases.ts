import type {
  BaseModel,
  ModelSearchResponse,
  ResolveModelRequest,
  ResolveModelResponse,
} from '@adapterlab/contracts';
import type { BaseModelRecord } from '../../domain/models/base-model-record.js';
import type { BaseModelRepository } from '../../domain/ports/base-model-repository.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { HuggingFaceCatalog } from '../../domain/ports/huggingface-catalog.js';
import { isUniqueViolation } from '../../domain/shared/db-errors.js';
import { toIso } from '../../domain/shared/time.js';
import { normalizeGated } from '../../modules/models/huggingface.js';
import {
  classifyModelSupport,
  listRegisteredModels,
  lookupSupportedModel,
} from '../../modules/models/registry.js';

export class ModelServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: 400 | 404 | 502 = 400,
  ) {
    super(message);
    this.name = 'ModelServiceError';
  }
}

function mapBaseModel(row: BaseModelRecord): BaseModel {
  const support = classifyModelSupport(row.modelId, row.architecture);
  return {
    id: row.id,
    provider: row.provider as BaseModel['provider'],
    modelId: row.modelId,
    revision: row.revision,
    requestedRevision: row.requestedRevision ?? null,
    architecture: row.architecture ?? null,
    taskType: row.taskType,
    parameterCount: row.parameterCount ?? null,
    license: row.license ?? null,
    gated: row.gated,
    capabilities: {
      ...support.capabilities,
      ...(row.capabilitiesJson ?? {}),
    },
    modelCard: row.modelCardJson ?? {},
    supportStatus: support.supportStatus,
    supportNotes: support.supportNotes,
    createdAt: toIso(row.createdAt),
    lastResolvedAt: toIso(row.lastResolvedAt),
  };
}

function extractLicense(cardData: Record<string, unknown> | null | undefined): string | null {
  if (!cardData) return null;
  const license = cardData.license;
  if (typeof license === 'string') return license.slice(0, 128);
  if (Array.isArray(license) && typeof license[0] === 'string') return license[0].slice(0, 128);
  return null;
}

function estimateParameters(config: { num_parameters?: number } | null): number | null {
  if (!config?.num_parameters || !Number.isFinite(config.num_parameters)) {
    return null;
  }
  return Math.trunc(config.num_parameters);
}

export class ModelUseCases {
  constructor(
    private readonly models: BaseModelRepository,
    private readonly catalog: HuggingFaceCatalog,
    private readonly clock: Clock,
  ) {}

  async searchModels(query: string): Promise<ModelSearchResponse> {
    const trimmed = query.trim();
    if (!trimmed) {
      throw new ModelServiceError('Query parameter q is required');
    }

    const registryMatches = listRegisteredModels()
      .filter((entry) => entry.modelId.toLowerCase().includes(trimmed.toLowerCase()))
      .map((entry) => ({
        modelId: entry.modelId,
        provider: 'HUGGING_FACE' as const,
        pipelineTag: 'text-generation',
        likes: null,
        downloads: null,
        gated: entry.modelId.toLowerCase().includes('meta-llama'),
        supportStatus: entry.supportStatus,
        supportNotes: entry.notes,
      }));

    let remote: Awaited<ReturnType<HuggingFaceCatalog['searchModels']>> = [];
    try {
      remote = await this.catalog.searchModels(trimmed, 12);
    } catch (error) {
      if (registryMatches.length === 0) {
        throw new ModelServiceError(
          error instanceof Error ? error.message : 'Hugging Face search failed',
          502,
        );
      }
    }

    const remoteHits = remote.map((item) => {
      const support = classifyModelSupport(item.id, null);
      return {
        modelId: item.id,
        provider: 'HUGGING_FACE' as const,
        pipelineTag: item.pipeline_tag ?? null,
        likes: item.likes ?? null,
        downloads: item.downloads ?? null,
        gated: normalizeGated(item.gated),
        supportStatus: support.supportStatus,
        supportNotes: support.supportNotes,
      };
    });

    const seen = new Set<string>();
    const items = [...registryMatches, ...remoteHits].filter((item) => {
      const key = item.modelId.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    return {
      query: trimmed,
      items: items.slice(0, 20),
      note: 'Metadata-only search. No model weights are downloaded by browsing results.',
    };
  }

  async resolveModel(input: ResolveModelRequest): Promise<ResolveModelResponse> {
    const provider = input.provider ?? 'HUGGING_FACE';
    if (provider !== 'HUGGING_FACE') {
      throw new ModelServiceError('Only HUGGING_FACE provider is supported in Phase 1');
    }

    const modelId = input.modelId.trim();
    if (!modelId) {
      throw new ModelServiceError('modelId is required');
    }

    const requestedRevision = input.revision?.trim() || null;

    let info;
    try {
      info = await this.catalog.getModelInfo(modelId, requestedRevision);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Model resolve failed';
      const status = /not found/i.test(message) ? 404 : /denied access/i.test(message) ? 400 : 502;
      throw new ModelServiceError(message, status);
    }

    const revision = info.sha;
    if (!revision) {
      throw new ModelServiceError(`Hugging Face did not return an immutable revision for ${modelId}`, 502);
    }

    let architecture: string | null = null;
    let parameterCount: number | null = null;
    let configJson: Record<string, unknown> = {};

    try {
      const config = await this.catalog.getModelConfig(modelId, revision);
      if (config) {
        architecture = config.architectures?.[0] ?? config.model_type ?? null;
        parameterCount = estimateParameters(config);
        configJson = {
          modelType: config.model_type ?? null,
          architectures: config.architectures ?? [],
          torchDtype: config.torch_dtype ?? null,
        };
      }
    } catch (error) {
      configJson = {
        configError: error instanceof Error ? error.message : 'config.json unavailable',
      };
    }

    const support = classifyModelSupport(modelId, architecture);
    const registry = lookupSupportedModel(modelId);
    const capabilities = {
      ...support.capabilities,
      ...(registry?.capabilities ?? {}),
    };

    const license = extractLicense(info.cardData ?? undefined);
    const gated = normalizeGated(info.gated);
    const modelCard = {
      pipelineTag: info.pipeline_tag ?? null,
      tags: (info.tags ?? []).slice(0, 40),
      config: configJson,
    };

    const now = this.clock.now();
    const matched = await this.models.findByProviderModelRevision(provider, modelId, revision);

    let row: BaseModelRecord;
    if (matched) {
      row = await this.models.updateResolved(matched.id, {
        requestedRevision,
        architecture,
        taskType: 'CAUSAL_LM',
        parameterCount,
        license,
        gated,
        capabilitiesJson: capabilities,
        modelCardJson: modelCard,
        lastResolvedAt: now,
      });
    } else {
      try {
        row = await this.models.insertResolved({
          provider,
          modelId,
          revision,
          requestedRevision,
          architecture,
          taskType: 'CAUSAL_LM',
          parameterCount,
          license,
          gated,
          capabilitiesJson: capabilities,
          modelCardJson: modelCard,
          createdAt: now,
          lastResolvedAt: now,
        });
      } catch (error) {
        if (!isUniqueViolation(error)) {
          throw error;
        }
        const again = await this.models.findByProviderModelRevision(provider, modelId, revision);
        if (!again) {
          throw error;
        }
        row = again;
      }
    }

    return {
      model: mapBaseModel(row),
      downloadedWeights: false,
    };
  }

  async listResolvedModels(): Promise<BaseModel[]> {
    const rows = await this.models.listResolved();
    return rows.map(mapBaseModel);
  }
}
