import type { DatasetVersionManifest, DatasetValidationReport } from '@adapterlab/contracts';
import type { DatasetRecord, DatasetVersionRecord } from '../datasets/dataset-record.js';

export type DatasetInsert = {
  projectId: string;
  name: string;
  description: string | null;
};

export type DatasetPatch = {
  name?: string;
  description?: string | null;
  updatedAt: Date;
};

export type DatasetVersionInsert = {
  id: string;
  datasetId: string;
  versionNumber: number;
  format: 'JSONL';
  schemaType: string;
  manifestJson: DatasetVersionManifest;
  rowCount: number;
  trainRowCount: number;
  validationRowCount: number;
  contentFingerprint: string;
  sourceChecksum: string | null;
  status: string;
  validationReportJson: DatasetValidationReport;
  createdBy: string;
};

export type DatasetVersionWithDataset = {
  version: DatasetVersionRecord;
  dataset: DatasetRecord;
};

export interface DatasetRepository {
  listActiveByProject(projectId: string): Promise<DatasetRecord[]>;
  findActiveById(id: string): Promise<DatasetRecord | null>;
  insert(values: DatasetInsert): Promise<DatasetRecord>;
  updateActive(id: string, patch: DatasetPatch): Promise<DatasetRecord | null>;
  softDelete(id: string, deletedAt: Date): Promise<boolean>;
  touch(id: string, updatedAt: Date): Promise<void>;
  listVersions(datasetId: string): Promise<DatasetVersionRecord[]>;
  findVersionById(id: string): Promise<DatasetVersionRecord | null>;
  nextVersionNumber(datasetId: string): Promise<number>;
  insertVersion(values: DatasetVersionInsert): Promise<DatasetVersionRecord>;
  updateVersion(
    id: string,
    patch: { status?: string; manifestJson?: DatasetVersionManifest },
  ): Promise<DatasetVersionRecord | null>;
  findVersionInProject(
    datasetVersionId: string,
    projectId: string,
  ): Promise<DatasetVersionWithDataset | null>;
}
