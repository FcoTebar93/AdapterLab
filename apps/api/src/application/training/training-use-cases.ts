import type {
  CreateTrainingRunRequest,
  TrainingJobSpec,
  TrainingRun,
  TrainingRunStatus,
} from '@adapterlab/contracts';
import { and, desc, eq, isNull, max } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { AppDatabase } from '../../db/client.js';
import {
  adapterVersions,
  artifacts,
  baseModels,
  computeTargets,
  datasetVersions,
  datasets,
  jobEvents,
  jobs,
  outboxEvents,
  projects,
  trainingRuns,
  type TrainingRunRow,
} from '../../db/schema/index.js';
import { lookupSupportedModel } from '../../modules/models/registry.js';
import { getLocalComputeTarget, parseStoredHardware } from '../system/compute-targets.js';
import { evaluateQloraCapability } from '../../modules/training/qlora-capability.js';
import { resolveTrainingConfig } from '../../modules/training/presets.js';

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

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

async function requireProject(db: AppDatabase, projectId: string): Promise<void> {
  const [row] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!row) {
    throw new TrainingValidationError(`Project not found: ${projectId}`);
  }
}

export async function mapTrainingRun(db: AppDatabase, row: TrainingRunRow): Promise<TrainingRun> {
  let adapterVersionId: string | null = null;
  const [version] = await db
    .select({ id: adapterVersions.id })
    .from(adapterVersions)
    .where(eq(adapterVersions.trainingRunId, row.id))
    .limit(1);
  if (version) {
    adapterVersionId = version.id;
  }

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

export async function listTrainingRuns(db: AppDatabase, projectId: string): Promise<TrainingRun[]> {
  await requireProject(db, projectId);
  const rows = await db
    .select()
    .from(trainingRuns)
    .where(eq(trainingRuns.projectId, projectId))
    .orderBy(desc(trainingRuns.createdAt))
    .limit(100);
  return Promise.all(rows.map((row) => mapTrainingRun(db, row)));
}

export async function getTrainingRun(db: AppDatabase, id: string): Promise<TrainingRun> {
  const [row] = await db.select().from(trainingRuns).where(eq(trainingRuns.id, id)).limit(1);
  if (!row) {
    throw new TrainingNotFoundError(id);
  }
  return mapTrainingRun(db, row);
}

export async function createTrainingRun(
  db: AppDatabase,
  projectId: string,
  input: CreateTrainingRunRequest,
): Promise<TrainingRun> {
  await requireProject(db, projectId);

  const name = input.name.trim();
  const adapterName = input.adapterName.trim();
  if (!name) {
    throw new TrainingValidationError('Training run name is required');
  }
  if (!adapterName) {
    throw new TrainingValidationError('Adapter name is required');
  }

  const [model] = await db
    .select()
    .from(baseModels)
    .where(eq(baseModels.id, input.baseModelId))
    .limit(1);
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
  const localTarget = await getLocalComputeTarget(db);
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

  const [version] = await db
    .select({
      version: datasetVersions,
      dataset: datasets,
    })
    .from(datasetVersions)
    .innerJoin(datasets, eq(datasets.id, datasetVersions.datasetId))
    .where(
      and(
        eq(datasetVersions.id, input.datasetVersionId),
        eq(datasets.projectId, projectId),
        isNull(datasets.deletedAt),
      ),
    )
    .limit(1);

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

  const [trainArtifact] = await db
    .select()
    .from(artifacts)
    .where(eq(artifacts.id, trainArtifactId))
    .limit(1);
  if (!trainArtifact) {
    throw new TrainingValidationError('Train artifact metadata is missing');
  }

  let validationStorageKey: string | null = null;
  const validationArtifactId = version.version.manifestJson.validationArtifactId;
  if (validationArtifactId) {
    const [validationArtifact] = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.id, validationArtifactId))
      .limit(1);
    if (!validationArtifact) {
      throw new TrainingValidationError('Validation artifact metadata is missing');
    }
    validationStorageKey = validationArtifact.storageKey;
  }

  let resolvedComputeTargetId = input.computeTargetId ?? null;
  let dispatchToLocalQueue = true;
  if (resolvedComputeTargetId) {
    const [target] = await db
      .select()
      .from(computeTargets)
      .where(eq(computeTargets.id, resolvedComputeTargetId))
      .limit(1);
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
      const local = await getLocalComputeTarget(db);
      if (!local || local.id !== target.id) {
        throw new TrainingValidationError('Invalid local compute target');
      }
    }
  } else {
    const local = await getLocalComputeTarget(db);
    resolvedComputeTargetId = local?.id ?? null;
  }

  const trainingRunId = randomUUID();
  const jobId = randomUUID();
  const now = new Date();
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

  await db.transaction(async (tx) => {
    await tx.insert(jobs).values({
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

    await tx.insert(jobEvents).values({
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
      await tx.insert(outboxEvents).values({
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

    await tx.insert(trainingRuns).values({
      id: trainingRunId,
      projectId,
      name,
      status: 'QUEUED',
      baseModelId: model.id,
      datasetVersionId: version.version.id,
      trainingMethod: 'SFT',
      adapterMethod: 'LORA',
      quantizationMode: config.quantizationMode,
      preset: config.preset,
      configJson: config,
      environmentJson: null,
      seed: config.seed,
      computeTargetId: resolvedComputeTargetId,
      jobId,
      createdAt: now,
      updatedAt: now,
    });
  });

  return getTrainingRun(db, trainingRunId);
}

/** Exported for tests — next adapter version number helper. */
export async function nextAdapterVersionNumber(
  db: AppDatabase,
  adapterId: string,
): Promise<number> {
  const [agg] = await db
    .select({ maxVersion: max(adapterVersions.versionNumber) })
    .from(adapterVersions)
    .where(eq(adapterVersions.adapterId, adapterId));
  return Number(agg?.maxVersion ?? 0) + 1;
}
