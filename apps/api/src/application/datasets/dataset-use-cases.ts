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
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { DatasetRepository } from '../../domain/ports/dataset-repository.js';
import type { JsonlProcessor } from '../../domain/ports/jsonl-processor.js';
import type { ProjectRepository } from '../../domain/ports/project-repository.js';
import type { UnitOfWork } from '../../domain/ports/unit-of-work.js';
import type { DatasetRecord, DatasetVersionRecord } from '../../domain/datasets/dataset-record.js';
import {
  contentFingerprintFor,
  splitRowsDeterministically,
  type ParsedDatasetRow,
} from '../../domain/datasets/jsonl.js';
import { isUniqueViolation } from '../../domain/shared/db-errors.js';
import { requireProject } from '../../domain/shared/project-guard.js';
import { toIso } from '../../domain/shared/time.js';

export function mapDataset(row: DatasetRecord): Dataset {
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

export function mapDatasetVersion(row: DatasetVersionRecord): DatasetVersion {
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

export type CreateVersionUpload = {
  trainPath: string;
  trainFilename: string;
  validationPath?: string | null;
  validationFilename?: string | null;
  options: CreateDatasetVersionRequest;
  maxRows: number;
};

export class DatasetUseCases {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly datasets: DatasetRepository,
    private readonly storage: ArtifactStorage,
    private readonly jsonl: JsonlProcessor,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: Clock,
  ) {}

  private async requireActiveDataset(datasetId: string): Promise<DatasetRecord> {
    const row = await this.datasets.findActiveById(datasetId);
    if (!row) {
      throw new DatasetNotFoundError(datasetId);
    }
    return row;
  }

  async listDatasets(projectId: string): Promise<Dataset[]> {
    await requireProject(this.projects, projectId, (message) => new DatasetValidationError(message));
    const rows = await this.datasets.listActiveByProject(projectId);
    return rows.map(mapDataset);
  }

  async getDataset(id: string): Promise<Dataset> {
    const row = await this.requireActiveDataset(id);
    return mapDataset(row);
  }

  async createDataset(projectId: string, input: CreateDatasetRequest): Promise<Dataset> {
    await requireProject(this.projects, projectId, (message) => new DatasetValidationError(message));
    const name = normalizeName(input.name);
    const description = input.description === undefined ? null : input.description?.trim() || null;

    try {
      const row = await this.datasets.insert({ projectId, name, description });
      return mapDataset(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new DatasetConflictError(`A dataset named "${name}" already exists in this project`);
      }
      throw error;
    }
  }

  async updateDataset(id: string, input: UpdateDatasetRequest): Promise<Dataset> {
    if (input.name === undefined && input.description === undefined) {
      throw new DatasetValidationError('Provide at least one field to update');
    }

    await this.requireActiveDataset(id);

    const patch: { name?: string; description?: string | null; updatedAt: Date } = {
      updatedAt: this.clock.now(),
    };
    if (input.name !== undefined) {
      patch.name = normalizeName(input.name);
    }
    if (input.description !== undefined) {
      patch.description = input.description?.trim() || null;
    }

    try {
      const row = await this.datasets.updateActive(id, patch);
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

  async softDeleteDataset(id: string): Promise<void> {
    const deleted = await this.datasets.softDelete(id, this.clock.now());
    if (!deleted) {
      throw new DatasetNotFoundError(id);
    }
  }

  async listDatasetVersions(datasetId: string): Promise<DatasetVersion[]> {
    await this.requireActiveDataset(datasetId);
    const rows = await this.datasets.listVersions(datasetId);
    return rows.map(mapDatasetVersion);
  }

  async getDatasetVersion(id: string): Promise<DatasetVersion> {
    const row = await this.datasets.findVersionById(id);
    if (!row) {
      throw new DatasetVersionNotFoundError(id);
    }
    return mapDatasetVersion(row);
  }

  async createDatasetVersion(datasetId: string, upload: CreateVersionUpload): Promise<DatasetVersion> {
    const dataset = await this.requireActiveDataset(datasetId);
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

    const sourceChecksum = (await this.storage.checksumLocalFile(upload.trainPath)).checksum;
    const trainValidation = await this.jsonl.validateJsonlFile(upload.trainPath, schemaType, {
      maxRows: upload.maxRows,
    });

    let validationRows: ParsedDatasetRow[] = [];
    let validationReport = trainValidation.report;
    let trainRows = trainValidation.rows;

    if (hasValidationFile && upload.validationPath) {
      const validationResult = await this.jsonl.validateJsonlFile(upload.validationPath, schemaType, {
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

    const nextVersion = await this.datasets.nextVersionNumber(datasetId);
    const versionId = randomUUID();

    const emptyManifest = {
      schemaType,
      format: 'JSONL' as const,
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
      const invalidRow = await this.datasets.insertVersion({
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
      });

      await this.datasets.touch(datasetId, this.clock.now());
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

    const workDir = await this.storage.createWorkDir(join('datasets', versionId));
    const trainTemp = join(workDir, 'train.jsonl');
    const validationTemp = join(workDir, 'validation.jsonl');

    try {
      const trainWritten = await this.jsonl.writeCanonicalJsonl(trainTemp, trainRows);
      let validationWritten: { checksum: string; sizeBytes: number } | null = null;
      if (validationRows.length > 0) {
        validationWritten = await this.jsonl.writeCanonicalJsonl(validationTemp, validationRows);
      }

      const trainKey = `projects/${dataset.projectId}/datasets/${datasetId}/versions/${versionId}/train.jsonl`;
      const storedTrain = await this.storage.putFile(trainKey, trainTemp);

      let storedValidation: Awaited<ReturnType<ArtifactStorage['putFile']>> | null = null;
      let validationKey: string | null = null;
      if (validationWritten) {
        validationKey = `projects/${dataset.projectId}/datasets/${datasetId}/versions/${versionId}/validation.jsonl`;
        storedValidation = await this.storage.putFile(validationKey, validationTemp);
      }

      const readyReport = {
        ...validationReport,
        acceptedRows: trainRows.length + validationRows.length,
        rejectedRows: 0,
      };

      const version = await this.unitOfWork.transaction(async (ports) => {
        const trainArtifact = await ports.artifacts.insert({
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
        });

        let validationArtifactId: string | null = null;
        if (storedValidation && validationKey && validationWritten) {
          const validationArtifact = await ports.artifacts.insert({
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
          });
          validationArtifactId = validationArtifact.id;
        }

        const manifest = {
          ...emptyManifest,
          trainArtifactId: trainArtifact.id,
          validationArtifactId,
          duplicateRowCount: readyReport.duplicateRows,
        };

        const row = await ports.datasets.insertVersion({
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
        });

        await ports.datasets.touch(datasetId, this.clock.now());
        return row;
      });

      return mapDatasetVersion(version);
    } finally {
      await this.storage.removeTree(workDir);
    }
  }

  async previewDatasetVersion(versionId: string, limit = 20): Promise<DatasetPreviewResponse> {
    const version = await this.getDatasetVersion(versionId);
    if (version.status !== 'READY') {
      throw new DatasetValidationError('Only READY dataset versions can be previewed');
    }

    const artifactRows = await this.unitOfWork.ports.artifacts.listByOwner('DATASET_VERSION', versionId);

    const items: DatasetPreviewResponse['items'] = [];
    let remaining = Math.max(1, Math.min(limit, 100));

    for (const artifact of artifactRows) {
      if (remaining <= 0) break;
      const split = artifact.kind === 'DATASET_VALIDATION_JSONL' ? 'validation' : 'train';
      const stream = await this.storage.get(artifact.storageKey);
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

  async tombstoneDatasetVersion(versionId: string): Promise<DatasetVersion> {
    const row = await this.datasets.findVersionById(versionId);
    if (!row) {
      throw new DatasetVersionNotFoundError(versionId);
    }
    if (row.status === 'DELETING') {
      return mapDatasetVersion(row);
    }

    const ownedArtifacts = await this.unitOfWork.ports.artifacts.listByOwner(
      'DATASET_VERSION',
      versionId,
    );

    for (const artifact of ownedArtifacts) {
      await this.storage.delete(artifact.storageKey);
    }

    if (ownedArtifacts.length > 0) {
      await this.unitOfWork.ports.artifacts.deleteByOwner('DATASET_VERSION', versionId);
    }

    const updated = await this.datasets.updateVersion(versionId, {
      status: 'DELETING',
      manifestJson: {
        ...row.manifestJson,
        trainArtifactId: null,
        validationArtifactId: null,
      },
    });

    if (!updated) {
      throw new DatasetVersionNotFoundError(versionId);
    }

    return mapDatasetVersion(updated);
  }
}
