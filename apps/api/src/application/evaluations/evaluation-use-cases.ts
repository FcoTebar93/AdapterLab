import type {
  CreateEvaluationRunRequest,
  EvaluationJobSpec,
  EvaluationReportResponse,
  EvaluationReportRow,
  EvaluationRun,
  EvaluationRunConfig,
  EvaluationRunStatus,
} from '@adapterlab/contracts';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import type { AppDatabase } from '../../db/client.js';
import {
  adapterVersions,
  adapters,
  artifacts,
  baseModels,
  datasetVersions,
  datasets,
  evaluationRuns,
  jobEvents,
  jobs,
  outboxEvents,
  projects,
  type EvaluationRunRow,
} from '../../db/schema/index.js';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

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

function mapEvaluationRun(row: EvaluationRunRow): EvaluationRun {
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

async function requireProject(db: AppDatabase, projectId: string): Promise<void> {
  const [row] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!row) {
    throw new EvaluationValidationError(`Project not found: ${projectId}`);
  }
}

export async function listEvaluationRuns(
  db: AppDatabase,
  projectId: string,
  adapterVersionId?: string,
): Promise<EvaluationRun[]> {
  await requireProject(db, projectId);
  const rows = adapterVersionId
    ? await db
        .select()
        .from(evaluationRuns)
        .where(
          and(
            eq(evaluationRuns.projectId, projectId),
            eq(evaluationRuns.adapterVersionId, adapterVersionId),
          ),
        )
        .orderBy(desc(evaluationRuns.createdAt))
        .limit(100)
    : await db
        .select()
        .from(evaluationRuns)
        .where(eq(evaluationRuns.projectId, projectId))
        .orderBy(desc(evaluationRuns.createdAt))
        .limit(100);
  return rows.map(mapEvaluationRun);
}

export async function getEvaluationRun(db: AppDatabase, id: string): Promise<EvaluationRun> {
  const [row] = await db.select().from(evaluationRuns).where(eq(evaluationRuns.id, id)).limit(1);
  if (!row) {
    throw new EvaluationNotFoundError(id);
  }
  return mapEvaluationRun(row);
}

export async function createEvaluationRun(
  db: AppDatabase,
  projectId: string,
  input: CreateEvaluationRunRequest,
): Promise<EvaluationRun> {
  await requireProject(db, projectId);
  const name = input.name.trim();
  if (!name) {
    throw new EvaluationValidationError('Evaluation name is required');
  }
  const config = defaultConfig(input);

  const [adapterVersion] = await db
    .select({
      version: adapterVersions,
      adapter: adapters,
      model: baseModels,
    })
    .from(adapterVersions)
    .innerJoin(adapters, eq(adapters.id, adapterVersions.adapterId))
    .innerJoin(baseModels, eq(baseModels.id, adapterVersions.baseModelId))
    .where(
      and(
        eq(adapterVersions.id, input.adapterVersionId),
        eq(adapters.projectId, projectId),
      ),
    )
    .limit(1);

  if (!adapterVersion) {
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

  const [dataset] = await db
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
  const [evalArtifact] = await db.select().from(artifacts).where(eq(artifacts.id, evalArtifactId)).limit(1);
  if (!evalArtifact) {
    throw new EvaluationValidationError('Evaluation dataset artifact metadata is missing');
  }

  const rowCount = dataset.version.manifestJson.validationArtifactId
    ? dataset.version.validationRowCount
    : dataset.version.trainRowCount;
  if (rowCount < 1) {
    throw new EvaluationValidationError('Evaluation dataset has no rows');
  }

  const evaluationRunId = randomUUID();
  const jobId = randomUUID();
  const now = new Date();
  const reportKey = `projects/${projectId}/evaluations/${evaluationRunId}/report.jsonl`;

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

  await db.transaction(async (tx) => {
    await tx.insert(jobs).values({
      id: jobId,
      projectId,
      kind: 'EVALUATION',
      status: 'QUEUED',
      payloadJson: jobSpec,
      schemaVersion: 1,
      attempt: 0,
      maxAttempts: 2,
      idempotencyKey: `evaluation:${evaluationRunId}`,
      createdAt: now,
      updatedAt: now,
    });

    await tx.insert(jobEvents).values({
      jobId,
      eventType: 'STATE_CHANGED',
      sequence: 1,
      payloadJson: {
        status: 'QUEUED',
        message: 'Evaluation job queued',
        evaluationRunId,
      },
    });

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

    await tx.insert(evaluationRuns).values({
      id: evaluationRunId,
      projectId,
      name,
      adapterVersionId: adapterVersion.version.id,
      datasetVersionId: dataset.version.id,
      baseModelId: adapterVersion.model.id,
      status: 'QUEUED',
      configJson: config,
      summaryJson: null,
      reportArtifactId: null,
      jobId,
      createdAt: now,
      updatedAt: now,
    });
  });

  return getEvaluationRun(db, evaluationRunId);
}

export async function getEvaluationReport(
  db: AppDatabase,
  storage: ArtifactStorage,
  id: string,
): Promise<EvaluationReportResponse> {
  const run = await getEvaluationRun(db, id);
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

  const [artifact] = await db.select().from(artifacts).where(eq(artifacts.id, run.reportArtifactId)).limit(1);
  if (!artifact) {
    throw new EvaluationValidationError('Report artifact metadata is missing');
  }

  const absolute = storage.absolutePathFor(artifact.storageKey);
  const items: EvaluationReportRow[] = [];
  const rl = createInterface({ input: createReadStream(absolute, { encoding: 'utf8' }), crlfDelay: Infinity });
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
