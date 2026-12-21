import type {
  CreateEvaluationRunRequest,
  EvaluationJobSpec,
  EvaluationReportResponse,
  EvaluationReportRow,
  EvaluationRun,
  EvaluationRunConfig,
  EvaluationRunStatus,
} from '@adapterlab/contracts';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import type { AdapterRepository } from '../../domain/ports/adapter-repository.js';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { ComputeTargetRepository } from '../../domain/ports/compute-target-repository.js';
import type { DatasetRepository } from '../../domain/ports/dataset-repository.js';
import type { EvaluationRepository } from '../../domain/ports/evaluation-repository.js';
import type { ProjectRepository } from '../../domain/ports/project-repository.js';
import type { UnitOfWork } from '../../domain/ports/unit-of-work.js';
import type { EvaluationRunRecord } from '../../domain/evaluations/evaluation-record.js';
import { requireProject } from '../../domain/shared/project-guard.js';
import { toIso } from '../../domain/shared/time.js';

function selectEvaluationArtifactId(manifest: {
  validationArtifactId?: string | null;
  trainArtifactId?: string | null;
}): string | null {
  return manifest.validationArtifactId ?? manifest.trainArtifactId ?? null;
}

export class EvaluationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EvaluationValidationError';
  }
}

export class EvaluationNotFoundError extends Error {
  constructor(id: string) {
    super(`Evaluation run not found: ${id}`);
    this.name = 'EvaluationNotFoundError';
  }
}

/** Fail closed on base revision drift unless the caller opts into compatibility mode. */
export function assertBaseRevisionCompatible(
  trainedRevision: string,
  catalogueRevision: string,
  compatibilityMode: boolean,
): void {
  if (compatibilityMode) return;
  if (trainedRevision !== catalogueRevision) {
    throw new EvaluationValidationError(
      `Base-model revision mismatch: adapter was trained on ${trainedRevision} but catalogue revision is ${catalogueRevision}. Enable compatibilityMode to override.`,
    );
  }
}

function defaultConfig(input: CreateEvaluationRunRequest): EvaluationRunConfig {
  return {
    schemaVersion: 1,
    seed: input.seed ?? 42,
    maxSamples: input.maxSamples ?? 16,
    maxNewTokens: input.maxNewTokens ?? 64,
    temperature: input.temperature ?? 0,
    topP: input.topP ?? 1,
    doSample: input.doSample ?? false,
    compatibilityMode: input.compatibilityMode ?? false,
    computeLoss: input.computeLoss ?? false,
  };
}

function mapEvaluationRun(row: EvaluationRunRecord): EvaluationRun {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    status: row.status as EvaluationRunStatus,
    adapterVersionId: row.adapterVersionId,
    datasetVersionId: row.datasetVersionId,
    baseModelId: row.baseModelId,
    config: row.configJson,
    summary: row.summaryJson,
    reportArtifactId: row.reportArtifactId ?? null,
    jobId: row.jobId ?? null,
    startedAt: toIso(row.startedAt),
    finishedAt: toIso(row.finishedAt),
    failureCode: row.failureCode ?? null,
    failureMessage: row.failureMessage ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class EvaluationUseCases {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly adapters: AdapterRepository,
    private readonly datasets: DatasetRepository,
    private readonly evaluations: EvaluationRepository,
    private readonly computeTargets: ComputeTargetRepository,
    private readonly storage: ArtifactStorage,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: Clock,
  ) {}

  async listEvaluationRuns(projectId: string, adapterVersionId?: string): Promise<EvaluationRun[]> {
    await requireProject(
      this.projects,
      projectId,
      (message) => new EvaluationValidationError(message),
    );
    const rows = await this.evaluations.listByProject(projectId, adapterVersionId);
    return rows.map(mapEvaluationRun);
  }

  async getEvaluationRun(id: string): Promise<EvaluationRun> {
    const row = await this.evaluations.findById(id);
    if (!row) {
      throw new EvaluationNotFoundError(id);
    }
    return mapEvaluationRun(row);
  }

  async createEvaluationRun(
    projectId: string,
    input: CreateEvaluationRunRequest,
  ): Promise<EvaluationRun> {
    await requireProject(
      this.projects,
      projectId,
      (message) => new EvaluationValidationError(message),
    );
    const name = input.name.trim();
    if (!name) {
      throw new EvaluationValidationError('Evaluation name is required');
    }
    const config = defaultConfig(input);

    const adapterVersion = await this.adapters.findReadyVersionInProject(
      input.adapterVersionId,
      projectId,
    );

    if (!adapterVersion || !adapterVersion.model) {
      throw new EvaluationValidationError(`Adapter version not found in project: ${input.adapterVersionId}`);
    }
    if (adapterVersion.version.status !== 'READY') {
      throw new EvaluationValidationError(
        `Adapter version must be READY (status=${adapterVersion.version.status})`,
      );
    }

    const catalogueRevision = adapterVersion.model.revision;
    const trainedRevision = adapterVersion.version.trainingManifestJson.baseModelRevision;
    assertBaseRevisionCompatible(trainedRevision, catalogueRevision, config.compatibilityMode);

    const dataset = await this.datasets.findVersionInProject(input.datasetVersionId, projectId);

    if (!dataset) {
      throw new EvaluationValidationError(`Dataset version not found in project: ${input.datasetVersionId}`);
    }
    if (dataset.version.status !== 'READY') {
      throw new EvaluationValidationError(
        `Dataset version must be READY (status=${dataset.version.status})`,
      );
    }

    const evalArtifactId = selectEvaluationArtifactId(dataset.version.manifestJson);
    if (!evalArtifactId) {
      throw new EvaluationValidationError('Dataset version has no usable evaluation artifact');
    }
    const evalArtifact = await this.unitOfWork.ports.artifacts.findById(evalArtifactId);
    if (!evalArtifact) {
      throw new EvaluationValidationError('Evaluation dataset artifact metadata is missing');
    }

    const rowCount = dataset.version.manifestJson.validationArtifactId
      ? dataset.version.validationRowCount
      : dataset.version.trainRowCount;
    if (rowCount < 1) {
      throw new EvaluationValidationError('Evaluation dataset has no rows');
    }

    let resolvedComputeTargetId = input.computeTargetId ?? null;
    let dispatchToLocalQueue = true;
    if (resolvedComputeTargetId) {
      const target = await this.computeTargets.findById(resolvedComputeTargetId);
      if (!target) {
        throw new EvaluationValidationError(`Compute target not found: ${resolvedComputeTargetId}`);
      }
      if (target.revokedAt || target.status === 'REVOKED') {
        throw new EvaluationValidationError('Compute target is revoked');
      }
      if (target.providerType === 'REMOTE_AGENT') {
        if (target.status === 'OFFLINE' || target.status === 'DISABLED') {
          throw new EvaluationValidationError(
            `Remote agent is ${target.status}. Wait for heartbeat before queueing remote jobs.`,
          );
        }
        dispatchToLocalQueue = false;
      } else if (target.providerType === 'LOCAL') {
        const local = await this.computeTargets.getLocal();
        if (!local || local.id !== target.id) {
          throw new EvaluationValidationError('Invalid local compute target');
        }
      }
    } else {
      const local = await this.computeTargets.getLocal();
      resolvedComputeTargetId = local?.id ?? null;
    }

    const evaluationRunId = randomUUID();
    const jobId = randomUUID();
    const now = this.clock.now();
    const reportKey = `projects/${projectId}/evaluations/${evaluationRunId}/report.jsonl`;
    const adapterFiles = adapterVersion.version.artifactManifestJson.files.map((file) => ({
      relativePath: file.relativePath,
      checksumSha256: file.checksumSha256,
      sizeBytes: file.sizeBytes,
    }));

    const jobSpec: EvaluationJobSpec = {
      schemaVersion: 1,
      kind: 'EVALUATION',
      jobId,
      projectId,
      evaluationRunId,
      baseModel: {
        id: adapterVersion.model.id,
        provider: 'HUGGING_FACE',
        modelId: adapterVersion.model.modelId,
        revision: adapterVersion.model.revision,
        trustRemoteCode: false,
      },
      adapter: {
        adapterId: adapterVersion.adapter.id,
        adapterVersionId: adapterVersion.version.id,
        versionNumber: adapterVersion.version.versionNumber,
        rootStorageKey: adapterVersion.version.artifactManifestJson.rootStorageKey,
        expectedBaseModelId: adapterVersion.version.trainingManifestJson.baseModelId,
        expectedBaseRevision: trainedRevision,
        files: adapterFiles,
      },
      dataset: {
        datasetId: dataset.dataset.id,
        datasetVersionId: dataset.version.id,
        schemaType: dataset.version.schemaType as EvaluationJobSpec['dataset']['schemaType'],
        contentFingerprint: dataset.version.contentFingerprint,
        evalStorageKey: evalArtifact.storageKey,
        rowCount,
      },
      config,
      output: { reportKey },
    };

    await this.unitOfWork.transaction(async (ports) => {
      await ports.jobs.insert({
        id: jobId,
        projectId,
        kind: 'EVALUATION',
        status: 'QUEUED',
        payloadJson: jobSpec,
        schemaVersion: 1,
        attempt: 0,
        maxAttempts: 2,
        idempotencyKey: `evaluation:${evaluationRunId}`,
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
            ? 'Evaluation job queued for local worker'
            : 'Evaluation job queued for remote agent',
          evaluationRunId,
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

      await ports.evaluations.insert({
        id: evaluationRunId,
        projectId,
        name,
        adapterVersionId: adapterVersion.version.id,
        datasetVersionId: dataset.version.id,
        baseModelId: adapterVersion.model!.id,
        status: 'QUEUED',
        configJson: config,
        jobId,
        createdAt: now,
        updatedAt: now,
      });
    });

    return this.getEvaluationRun(evaluationRunId);
  }

  async getEvaluationReport(id: string): Promise<EvaluationReportResponse> {
    const run = await this.getEvaluationRun(id);
    if (!run.reportArtifactId) {
      return {
        evaluationRunId: run.id,
        summary: run.summary,
        items: [],
        notes: [
          run.status === 'SUCCEEDED'
            ? 'Report artifact missing.'
            : 'Report not available until the evaluation succeeds.',
          'GPU generation can be nondeterministic even with a fixed seed.',
        ],
      };
    }

    const artifact = await this.unitOfWork.ports.artifacts.findById(run.reportArtifactId);
    if (!artifact) {
      throw new EvaluationValidationError('Report artifact metadata is missing');
    }

    const stream = await this.storage.get(artifact.storageKey);
    const items: EvaluationReportRow[] = [];
    const rl = createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      items.push(JSON.parse(trimmed) as EvaluationReportRow);
    }

    return {
      evaluationRunId: run.id,
      summary: run.summary,
      items,
      notes: [
        ...(run.summary?.notes ?? []),
        'Side-by-side outputs are for qualitative comparison; AdapterLab does not invent an objective quality score.',
        'GPU generation can be nondeterministic even with a fixed seed.',
      ],
    };
  }
}
