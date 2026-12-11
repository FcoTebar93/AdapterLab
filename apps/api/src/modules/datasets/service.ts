import type {
  CreateDatasetRequest,
  CreateDatasetVersionRequest,
  Dataset,
  DatasetPreviewResponse,
  DatasetSchemaType,
  DatasetSplitMode,
  DatasetVersion,
  UpdateDatasetRequest,
} from '@adapterlab/contracts';
import { and, asc, desc, eq, isNull, max } from 'drizzle-orm';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import type { AppDatabase } from '../../db/client.js';
import {
  artifacts,
  datasetVersions,
  datasets,
  projects,
  type DatasetRow,
  type DatasetVersionManifest,
  type DatasetVersionRow,
} from '../../db/schema/index.js';
import {
  LocalFilesystemArtifactStorage,
  sha256File,
  type ArtifactStorage,
} from '../../storage/artifact-storage.js';
import {
  contentFingerprintFor,
  splitRowsDeterministically,
  validateJsonlFile,
  writeCanonicalJsonl,
  type ParsedDatasetRow,
} from './validate-jsonl.js';

function toIso(value: Date): string {
  return value.toISOString();
}

export function mapDataset(row: DatasetRow): Dataset {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    description: row.description ?? null,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
    deletedAt: row.deletedAt ? toIso(row.deletedAt) : null,
  };
}

export function mapDatasetVersion(row: DatasetVersionRow): DatasetVersion {
  return {
    id: row.id,
    datasetId: row.datasetId,
    versionNumber: row.versionNumber,
    format: 'JSONL',
    schemaType: row.schemaType as DatasetSchemaType,
    manifest: row.manifestJson,
    rowCount: row.rowCount,
    trainRowCount: row.trainRowCount,
    validationRowCount: row.validationRowCount,
    contentFingerprint: row.contentFingerprint,
    sourceChecksum: row.sourceChecksum ?? null,
    status: row.status as DatasetVersion['status'],
    validationReport: row.validationReportJson,
    createdAt: toIso(row.createdAt),
    createdBy: row.createdBy,
  };
}

export class DatasetConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatasetConflictError';
  }
}

export class DatasetNotFoundError extends Error {
  constructor(id: string) {
    super(`Dataset not found: ${id}`);
    this.name = 'DatasetNotFoundError';
  }
}

export class DatasetVersionNotFoundError extends Error {
  constructor(id: string) {
    super(`Dataset version not found: ${id}`);
    this.name = 'DatasetVersionNotFoundError';
  }
}

export class DatasetValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatasetValidationError';
  }
}

function normalizeName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new DatasetValidationError('Dataset name is required');
  }
  if (trimmed.length > 160) {
    throw new DatasetValidationError('Dataset name must be at most 160 characters');
  }
  return trimmed;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}

function createStorage(dataDir: string): ArtifactStorage {
  return new LocalFilesystemArtifactStorage(dataDir);
}

async function requireProject(db: AppDatabase, projectId: string): Promise<void> {
  const [row] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!row) {
    throw new DatasetValidationError(`Project not found: ${projectId}`);
  }
}

async function requireActiveDataset(db: AppDatabase, datasetId: string): Promise<DatasetRow> {
  const [row] = await db
    .select()
    .from(datasets)
    .where(and(eq(datasets.id, datasetId), isNull(datasets.deletedAt)))
    .limit(1);
  if (!row) {
    throw new DatasetNotFoundError(datasetId);
  }
  return row;
}

export async function listDatasets(db: AppDatabase, projectId: string): Promise<Dataset[]> {
  await requireProject(db, projectId);
  const rows = await db
    .select()
    .from(datasets)
    .where(and(eq(datasets.projectId, projectId), isNull(datasets.deletedAt)))
    .orderBy(asc(datasets.name));
  return rows.map(mapDataset);
}

export async function getDataset(db: AppDatabase, id: string): Promise<Dataset> {
  const row = await requireActiveDataset(db, id);
  return mapDataset(row);
}

export async function createDataset(
  db: AppDatabase,
  projectId: string,
  input: CreateDatasetRequest,
): Promise<Dataset> {
  await requireProject(db, projectId);
  const name = normalizeName(input.name);
  const description =
    input.description === undefined ? null : input.description?.trim() || null;

  try {
    const [row] = await db
      .insert(datasets)
      .values({
        projectId,
        name,
        description,
      })
      .returning();
    if (!row) {
      throw new Error('Failed to create dataset');
    }
    return mapDataset(row);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new DatasetConflictError(`A dataset named "${name}" already exists in this project`);
    }
    throw error;
  }
}

export async function updateDataset(
  db: AppDatabase,
  id: string,
  input: UpdateDatasetRequest,
): Promise<Dataset> {
  if (input.name === undefined && input.description === undefined) {
    throw new DatasetValidationError('Provide at least one field to update');
  }

  await requireActiveDataset(db, id);

  const patch: Partial<typeof datasets.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.name !== undefined) {
    patch.name = normalizeName(input.name);
  }
  if (input.description !== undefined) {
    patch.description = input.description?.trim() || null;
  }

  try {
    const [row] = await db
      .update(datasets)
      .set(patch)
      .where(and(eq(datasets.id, id), isNull(datasets.deletedAt)))
      .returning();
    if (!row) {
      throw new DatasetNotFoundError(id);
    }
    return mapDataset(row);
  } catch (error) {
    if (error instanceof DatasetNotFoundError) {
      throw error;
    }
    if (isUniqueViolation(error)) {
      throw new DatasetConflictError(`A dataset named "${patch.name}" already exists in this project`);
    }
    throw error;
  }
}

export async function softDeleteDataset(db: AppDatabase, id: string): Promise<void> {
  const [row] = await db
    .update(datasets)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(datasets.id, id), isNull(datasets.deletedAt)))
    .returning({ id: datasets.id });
  if (!row) {
    throw new DatasetNotFoundError(id);
  }
}

export async function listDatasetVersions(db: AppDatabase, datasetId: string): Promise<DatasetVersion[]> {
  await requireActiveDataset(db, datasetId);
  const rows = await db
    .select()
    .from(datasetVersions)
    .where(eq(datasetVersions.datasetId, datasetId))
    .orderBy(desc(datasetVersions.versionNumber));
  return rows.map(mapDatasetVersion);
}

export async function getDatasetVersion(db: AppDatabase, id: string): Promise<DatasetVersion> {
  const [row] = await db.select().from(datasetVersions).where(eq(datasetVersions.id, id)).limit(1);
  if (!row) {
    throw new DatasetVersionNotFoundError(id);
  }
  return mapDatasetVersion(row);
}

export type CreateVersionUpload = {
  trainPath: string;
  trainFilename: string;
  validationPath?: string | null;
  validationFilename?: string | null;
  options: CreateDatasetVersionRequest;
  maxRows: number;
};

export async function createDatasetVersion(
  db: AppDatabase,
  dataDir: string,
  datasetId: string,
  upload: CreateVersionUpload,
): Promise<DatasetVersion> {
  const dataset = await requireActiveDataset(db, datasetId);
  const schemaType = upload.options.schemaType;
  const hasValidationFile = Boolean(upload.validationPath);
  let splitMode: DatasetSplitMode = upload.options.splitMode ?? (hasValidationFile ? 'EXPLICIT' : 'NONE');

  if (hasValidationFile && splitMode === 'DETERMINISTIC') {
    throw new DatasetValidationError(
      'Provide either an explicit validation file or a deterministic split, not both',
    );
  }
  if (hasValidationFile) {
    splitMode = 'EXPLICIT';
  }
  if (splitMode === 'DETERMINISTIC' && upload.options.validationRatio == null) {
    throw new DatasetValidationError('Deterministic split requires validationRatio');
  }
  if (splitMode === 'EXPLICIT' && !hasValidationFile) {
    throw new DatasetValidationError('Explicit split requires a validation JSONL file');
  }

  const sourceChecksum = (await sha256File(upload.trainPath)).checksum;
  const trainValidation = await validateJsonlFile(upload.trainPath, schemaType, {
    maxRows: upload.maxRows,
  });

  let validationRows: ParsedDatasetRow[] = [];
  let validationReport = trainValidation.report;
  let trainRows = trainValidation.rows;

  if (hasValidationFile && upload.validationPath) {
    const validationResult = await validateJsonlFile(upload.validationPath, schemaType, {
      maxRows: upload.maxRows,
    });
    validationRows = validationResult.rows;
    validationReport = {
      acceptedRows: trainValidation.report.acceptedRows + validationResult.report.acceptedRows,
      rejectedRows: trainValidation.report.rejectedRows + validationResult.report.rejectedRows,
      duplicateRows: trainValidation.report.duplicateRows + validationResult.report.duplicateRows,
      errors: [...trainValidation.report.errors, ...validationResult.report.errors].slice(0, 50),
      warnings: [...trainValidation.report.warnings, ...validationResult.report.warnings].slice(0, 50),
      truncated:
        trainValidation.report.truncated ||
        validationResult.report.truncated ||
        trainValidation.report.errors.length + validationResult.report.errors.length > 50 ||
        trainValidation.report.warnings.length + validationResult.report.warnings.length > 50,
    };
  } else if (splitMode === 'DETERMINISTIC') {
    const ratio = upload.options.validationRatio ?? 0.1;
    const seed = upload.options.seed ?? 42;
    const split = splitRowsDeterministically(trainRows, ratio, seed);
    trainRows = split.train;
    validationRows = split.validation;
  }

  const seed = splitMode === 'DETERMINISTIC' ? (upload.options.seed ?? 42) : null;
  const validationRatio = splitMode === 'DETERMINISTIC' ? (upload.options.validationRatio ?? 0.1) : null;

  const [versionAgg] = await db
    .select({ maxVersion: max(datasetVersions.versionNumber) })
    .from(datasetVersions)
    .where(eq(datasetVersions.datasetId, datasetId));
  const nextVersion = Number(versionAgg?.maxVersion ?? 0) + 1;
  const versionId = randomUUID();

  const emptyManifest: DatasetVersionManifest = {
    schemaType,
    format: 'JSONL',
    sourceFilename: upload.trainFilename,
    validationFilename: upload.validationFilename ?? null,
    splitMode,
    validationRatio,
    seed,
    trainArtifactId: null,
    validationArtifactId: null,
    duplicateRowCount: validationReport.duplicateRows,
    sourceChecksumSha256: sourceChecksum,
  };

  if (validationReport.rejectedRows > 0) {
    // Keep INVALID version for actionable report; no usable artifacts.
    const [invalidRow] = await db
      .insert(datasetVersions)
      .values({
        id: versionId,
        datasetId,
        versionNumber: nextVersion,
        format: 'JSONL',
        schemaType,
        manifestJson: emptyManifest,
        rowCount: 0,
        trainRowCount: 0,
        validationRowCount: 0,
        contentFingerprint: `invalid:${sourceChecksum}:${nextVersion}`,
        sourceChecksum,
        status: 'INVALID',
        validationReportJson: validationReport,
        createdBy: 'LOCAL_USER',
      })
      .returning();

    await db
      .update(datasets)
      .set({ updatedAt: new Date() })
      .where(eq(datasets.id, datasetId));

    if (!invalidRow) {
      throw new Error('Failed to persist invalid dataset version');
    }
    return mapDatasetVersion(invalidRow);
  }

  if (trainRows.length === 0) {
    throw new DatasetValidationError('Dataset must contain at least one accepted training row');
  }

  const fingerprint = contentFingerprintFor(
    schemaType,
    splitMode,
    validationRatio,
    seed,
    trainRows,
    validationRows,
  );

  const storage = createStorage(dataDir);
  const workDir = join(dataDir, 'staging', 'datasets', versionId);
  await mkdir(workDir, { recursive: true });
  const trainTemp = join(workDir, 'train.jsonl');
  const validationTemp = join(workDir, 'validation.jsonl');

  try {
    const trainWritten = await writeCanonicalJsonl(trainTemp, trainRows);
    let validationWritten: { checksum: string; sizeBytes: number } | null = null;
    if (validationRows.length > 0) {
      validationWritten = await writeCanonicalJsonl(validationTemp, validationRows);
    }

    const trainKey = `projects/${dataset.projectId}/datasets/${datasetId}/versions/${versionId}/train.jsonl`;
    const storedTrain = await storage.putFile(trainKey, trainTemp);

    let storedValidation: Awaited<ReturnType<ArtifactStorage['putFile']>> | null = null;
    let validationKey: string | null = null;
    if (validationWritten) {
      validationKey = `projects/${dataset.projectId}/datasets/${datasetId}/versions/${versionId}/validation.jsonl`;
      storedValidation = await storage.putFile(validationKey, validationTemp);
    }

    const readyReport = {
      ...validationReport,
      acceptedRows: trainRows.length + validationRows.length,
      rejectedRows: 0,
    };

    const version = await db.transaction(async (tx) => {
      const [trainArtifact] = await tx
        .insert(artifacts)
        .values({
          projectId: dataset.projectId,
          ownerType: 'DATASET_VERSION',
          ownerId: versionId,
          kind: 'DATASET_TRAIN_JSONL',
          storageKey: storedTrain.key,
          filename: 'train.jsonl',
          contentType: 'application/x-ndjson',
          format: 'JSONL',
          checksumSha256: trainWritten.checksum,
          sizeBytes: trainWritten.sizeBytes,
        })
        .returning();

      let validationArtifactId: string | null = null;
      if (storedValidation && validationKey && validationWritten) {
        const [validationArtifact] = await tx
          .insert(artifacts)
          .values({
            projectId: dataset.projectId,
            ownerType: 'DATASET_VERSION',
            ownerId: versionId,
            kind: 'DATASET_VALIDATION_JSONL',
            storageKey: storedValidation.key,
            filename: 'validation.jsonl',
            contentType: 'application/x-ndjson',
            format: 'JSONL',
            checksumSha256: validationWritten.checksum,
            sizeBytes: validationWritten.sizeBytes,
          })
          .returning();
        validationArtifactId = validationArtifact?.id ?? null;
      }

      const manifest: DatasetVersionManifest = {
        ...emptyManifest,
        trainArtifactId: trainArtifact?.id ?? null,
        validationArtifactId,
        duplicateRowCount: readyReport.duplicateRows,
      };

      const [row] = await tx
        .insert(datasetVersions)
        .values({
          id: versionId,
          datasetId,
          versionNumber: nextVersion,
          format: 'JSONL',
          schemaType,
          manifestJson: manifest,
          rowCount: trainRows.length + validationRows.length,
          trainRowCount: trainRows.length,
          validationRowCount: validationRows.length,
          contentFingerprint: fingerprint,
          sourceChecksum,
          status: 'READY',
          validationReportJson: readyReport,
          createdBy: 'LOCAL_USER',
        })
        .returning();

      await tx
        .update(datasets)
        .set({ updatedAt: new Date() })
        .where(eq(datasets.id, datasetId));

      if (!row) {
        throw new Error('Failed to create dataset version');
      }
      return row;
    });

    return mapDatasetVersion(version);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

export async function previewDatasetVersion(
  db: AppDatabase,
  dataDir: string,
  versionId: string,
  limit = 20,
): Promise<DatasetPreviewResponse> {
  const version = await getDatasetVersion(db, versionId);
  if (version.status !== 'READY') {
    throw new DatasetValidationError('Only READY dataset versions can be previewed');
  }

  const storage = createStorage(dataDir);
  const artifactRows = await db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.ownerType, 'DATASET_VERSION'), eq(artifacts.ownerId, versionId)))
    .orderBy(asc(artifacts.kind));

  const items: DatasetPreviewResponse['items'] = [];
  let remaining = Math.max(1, Math.min(limit, 100));

  for (const artifact of artifactRows) {
    if (remaining <= 0) break;
    const split = artifact.kind === 'DATASET_VALIDATION_JSONL' ? 'validation' : 'train';
    const stream = await storage.get(artifact.storageKey);
    const rl = createInterface({ input: stream, crlfDelay: Infinity });
    let line = 0;
    for await (const raw of rl) {
      if (!raw.trim()) continue;
      line += 1;
      items.push({
        line,
        split,
        record: JSON.parse(raw) as unknown,
      });
      remaining -= 1;
      if (remaining <= 0) break;
    }
  }

  return {
    versionId,
    items,
    truncated: items.length >= limit,
  };
}

export async function tombstoneDatasetVersion(
  db: AppDatabase,
  dataDir: string,
  versionId: string,
): Promise<DatasetVersion> {
  const [row] = await db.select().from(datasetVersions).where(eq(datasetVersions.id, versionId)).limit(1);
  if (!row) {
    throw new DatasetVersionNotFoundError(versionId);
  }
  if (row.status === 'DELETING') {
    return mapDatasetVersion(row);
  }

  const storage = createStorage(dataDir);
  const ownedArtifacts = await db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.ownerType, 'DATASET_VERSION'), eq(artifacts.ownerId, versionId)));

  for (const artifact of ownedArtifacts) {
    await storage.delete(artifact.storageKey);
  }

  if (ownedArtifacts.length > 0) {
    await db
      .delete(artifacts)
      .where(and(eq(artifacts.ownerType, 'DATASET_VERSION'), eq(artifacts.ownerId, versionId)));
  }

  const [updated] = await db
    .update(datasetVersions)
    .set({
      status: 'DELETING',
      manifestJson: {
        ...row.manifestJson,
        trainArtifactId: null,
        validationArtifactId: null,
      },
    })
    .where(eq(datasetVersions.id, versionId))
    .returning();

  if (!updated) {
    throw new DatasetVersionNotFoundError(versionId);
  }

  return mapDatasetVersion(updated);
}

/** Helper used by project deletion guard. */
export async function countActiveDatasetsForProject(
  db: AppDatabase,
  projectId: string,
): Promise<number> {
  const rows = await db
    .select({ id: datasets.id })
    .from(datasets)
    .where(and(eq(datasets.projectId, projectId), isNull(datasets.deletedAt)));
  return rows.length;
}
