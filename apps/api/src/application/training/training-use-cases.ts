import type {
  CreateTrainingRunRequest,
  TrainingJobSpec,
  TrainingRun,
  TrainingRunStatus,
} from '@adapterlab/contracts';
import { randomUUID } from 'node:crypto';
import type { BaseModelRepository } from '../../domain/ports/base-model-repository.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { ComputeTargetRepository } from '../../domain/ports/compute-target-repository.js';
import type { DatasetRepository } from '../../domain/ports/dataset-repository.js';
import type { ProjectRepository } from '../../domain/ports/project-repository.js';
import type { TrainingRunRepository } from '../../domain/ports/training-run-repository.js';
import type { UnitOfWork } from '../../domain/ports/unit-of-work.js';
import type { TrainingRunRecord } from '../../domain/training/training-record.js';
import { requireProject } from '../../domain/shared/project-guard.js';
import { toIso } from '../../domain/shared/time.js';
import { lookupSupportedModel } from '../../domain/models/registry.js';
import { parseStoredHardware } from '../system/compute-targets.js';
import { evaluateQloraCapability } from '../../domain/training/qlora-capability.js';
import { resolveTrainingConfig } from '../../domain/training/presets.js';

function trainingRunAdapterRootKey(projectId: string, trainingRunId: string): string {
  return `projects/${projectId}/training-runs/${trainingRunId}/adapter`;
}

export class TrainingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TrainingValidationError';
  }
}

export class TrainingNotFoundError extends Error {
  constructor(id: string) {
    super(`Training run not found: ${id}`);
    this.name = 'TrainingNotFoundError';
  }
}

export class TrainingUseCases {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly models: BaseModelRepository,
    private readonly datasets: DatasetRepository,
    private readonly trainingRuns: TrainingRunRepository,
    private readonly computeTargets: ComputeTargetRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: Clock,
  ) {}

  async mapTrainingRun(row: TrainingRunRecord): Promise<TrainingRun> {
    const adapterVersionId = await this.unitOfWork.ports.adapters.findAdapterVersionIdByTrainingRun(
      row.id,
    );

    return {
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      status: row.status as TrainingRunStatus,
      baseModelId: row.baseModelId,
      datasetVersionId: row.datasetVersionId,
      trainingMethod: 'SFT',
      adapterMethod: 'LORA',
      quantizationMode: row.quantizationMode as TrainingRun['quantizationMode'],
      preset: row.preset as TrainingRun['preset'],
      config: row.configJson,
      environment: row.environmentJson,
      seed: row.seed,
      computeTargetId: row.computeTargetId ?? null,
      jobId: row.jobId ?? null,
      adapterVersionId,
      startedAt: toIso(row.startedAt),
      finishedAt: toIso(row.finishedAt),
      failureCode: row.failureCode ?? null,
      failureMessage: row.failureMessage ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listTrainingRuns(projectId: string): Promise<TrainingRun[]> {
    await requireProject(this.projects, projectId, (message) => new TrainingValidationError(message));
    const rows = await this.trainingRuns.listByProject(projectId);
    return Promise.all(rows.map((row) => this.mapTrainingRun(row)));
  }

  async getTrainingRun(id: string): Promise<TrainingRun> {
    const row = await this.trainingRuns.findById(id);
    if (!row) {
      throw new TrainingNotFoundError(id);
    }
    return this.mapTrainingRun(row);
  }

  async createTrainingRun(projectId: string, input: CreateTrainingRunRequest): Promise<TrainingRun> {
    await requireProject(this.projects, projectId, (message) => new TrainingValidationError(message));

    const name = input.name.trim();
    const adapterName = input.adapterName.trim();
    if (!name) {
      throw new TrainingValidationError('Training run name is required');
    }
    if (!adapterName) {
      throw new TrainingValidationError('Adapter name is required');
    }

    const model = await this.models.findById(input.baseModelId);
    if (!model) {
      throw new TrainingValidationError(`Base model not found: ${input.baseModelId}`);
    }
    if (model.provider !== 'HUGGING_FACE') {
      throw new TrainingValidationError('Only Hugging Face base models are supported');
    }

    const support = lookupSupportedModel(model.modelId);
    if (!support || !support.capabilities.sft || !support.capabilities.lora) {
      throw new TrainingValidationError(
        `Model ${model.modelId} is not on the supported SFT+LoRA registry`,
      );
    }

    const quantizationMode = input.quantizationMode ?? 'NONE';
    const localTarget = await this.computeTargets.getLocal();
    const hardware = localTarget ? parseStoredHardware(localTarget.capabilitiesJson) : null;
    const qlora = evaluateQloraCapability({
      modelId: model.modelId,
      hardware,
      quantizationMode,
    });
    if (quantizationMode === '4BIT_NF4' && !qlora.available) {
      throw new TrainingValidationError(`QLoRA unavailable (${qlora.code}): ${qlora.message}`);
    }

    let config;
    try {
      config = resolveTrainingConfig(
        { ...input, name, adapterName, quantizationMode },
        {
          computeDtype: qlora.recommendedComputeDtype,
          doubleQuant: qlora.doubleQuant,
        },
      );
    } catch (error) {
      throw new TrainingValidationError(error instanceof Error ? error.message : String(error));
    }

    const version = await this.datasets.findVersionInProject(input.datasetVersionId, projectId);
    if (!version) {
      throw new TrainingValidationError(`Dataset version not found in project: ${input.datasetVersionId}`);
    }
    if (version.version.status !== 'READY') {
      throw new TrainingValidationError(
        `Dataset version must be READY (current status: ${version.version.status})`,
      );
    }
    if (version.version.trainRowCount < 1) {
      throw new TrainingValidationError('Dataset version has no training rows');
    }

    const trainArtifactId = version.version.manifestJson.trainArtifactId;
    if (!trainArtifactId) {
      throw new TrainingValidationError('Dataset version is missing a train artifact');
    }

    const trainArtifact = await this.unitOfWork.ports.artifacts.findById(trainArtifactId);
    if (!trainArtifact) {
      throw new TrainingValidationError('Train artifact metadata is missing');
    }

    let validationStorageKey: string | null = null;
    const validationArtifactId = version.version.manifestJson.validationArtifactId;
    if (validationArtifactId) {
      const validationArtifact = await this.unitOfWork.ports.artifacts.findById(validationArtifactId);
      if (!validationArtifact) {
        throw new TrainingValidationError('Validation artifact metadata is missing');
      }
      validationStorageKey = validationArtifact.storageKey;
    }

    let resolvedComputeTargetId = input.computeTargetId ?? null;
    let dispatchToLocalQueue = true;
    if (resolvedComputeTargetId) {
      const target = await this.computeTargets.findById(resolvedComputeTargetId);
      if (!target) {
        throw new TrainingValidationError(`Compute target not found: ${resolvedComputeTargetId}`);
      }
      if (target.revokedAt || target.status === 'REVOKED') {
        throw new TrainingValidationError('Compute target is revoked');
      }
      if (target.providerType === 'REMOTE_AGENT') {
        if (target.status === 'OFFLINE' || target.status === 'DISABLED') {
          throw new TrainingValidationError(
            `Remote agent is ${target.status}. Wait for heartbeat before queueing remote jobs.`,
          );
        }
        dispatchToLocalQueue = false;
      } else if (target.providerType === 'LOCAL') {
        const local = await this.computeTargets.getLocal();
        if (!local || local.id !== target.id) {
          throw new TrainingValidationError('Invalid local compute target');
        }
      }
    } else {
      const local = await this.computeTargets.getLocal();
      resolvedComputeTargetId = local?.id ?? null;
    }

    const trainingRunId = randomUUID();
    const jobId = randomUUID();
    const now = this.clock.now();
    const idempotencyKey = `training:${trainingRunId}`;

    const jobSpec: TrainingJobSpec = {
      schemaVersion: 1,
      kind: 'TRAINING',
      jobId,
      projectId,
      trainingRunId,
      baseModel: {
        id: model.id,
        provider: 'HUGGING_FACE',
        modelId: model.modelId,
        revision: model.revision,
        tokenizerId: null,
        tokenizerRevision: null,
        trustRemoteCode: false,
        architecture: model.architecture ?? null,
      },
      dataset: {
        datasetId: version.dataset.id,
        datasetVersionId: version.version.id,
        schemaType: version.version.schemaType as TrainingJobSpec['dataset']['schemaType'],
        contentFingerprint: version.version.contentFingerprint,
        trainStorageKey: trainArtifact.storageKey,
        validationStorageKey,
        trainRowCount: version.version.trainRowCount,
        validationRowCount: version.version.validationRowCount,
      },
      config,
      output: {
        adapterRootKey: trainingRunAdapterRootKey(projectId, trainingRunId),
      },
    };

    await this.unitOfWork.transaction(async (ports) => {
      await ports.jobs.insert({
        id: jobId,
        projectId,
        kind: 'TRAINING',
        status: 'QUEUED',
        payloadJson: jobSpec,
        schemaVersion: 1,
        attempt: 0,
        maxAttempts: 3,
        idempotencyKey,
        computeTargetId: resolvedComputeTargetId,
        createdAt: now,
        updatedAt: now,
      });

      await ports.jobs.insertEvent({
        jobId,
        eventType: 'STATE_CHANGED',
        sequence: 1,
        payloadJson: {
          status: 'QUEUED',
          message: dispatchToLocalQueue
            ? 'Training job queued for local worker'
            : 'Training job queued for remote agent',
          trainingRunId,
          computeTargetId: resolvedComputeTargetId,
        },
      });

      if (dispatchToLocalQueue) {
        await ports.outbox.insert({
          aggregateType: 'JOB',
          aggregateId: jobId,
          eventType: 'JOB_SUBMITTED',
          payloadJson: {
            jobId,
            schemaVersion: 1,
            createdAt: now.toISOString(),
            eventType: 'JOB_SUBMITTED',
          },
        });
      }

      await ports.trainingRuns.insert({
        id: trainingRunId,
        projectId,
        name,
        status: 'QUEUED',
        baseModelId: model.id,
        datasetVersionId: version.version.id,
        quantizationMode: config.quantizationMode,
        preset: config.preset,
        configJson: config,
        seed: config.seed,
        computeTargetId: resolvedComputeTargetId,
        jobId,
        createdAt: now,
        updatedAt: now,
      });
    });

    return this.getTrainingRun(trainingRunId);
  }

  async nextAdapterVersionNumber(adapterId: string): Promise<number> {
    return this.unitOfWork.ports.adapters.nextVersionNumber(adapterId);
  }
}
