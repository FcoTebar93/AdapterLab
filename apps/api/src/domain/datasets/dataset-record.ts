import type {
  DatasetSchemaType,
  DatasetValidationReport,
  DatasetVersionManifest,
} from '@adapterlab/contracts';

export type DatasetRecord = {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
};

export type DatasetVersionRecord = {
  id: string;
  datasetId: string;
  versionNumber: number;
  format: string;
  schemaType: DatasetSchemaType | string;
  manifestJson: DatasetVersionManifest;
  rowCount: number;
  trainRowCount: number;
  validationRowCount: number;
  contentFingerprint: string;
  sourceChecksum: string | null;
  status: string;
  validationReportJson: DatasetValidationReport;
  createdAt: Date;
  createdBy: string;
};
