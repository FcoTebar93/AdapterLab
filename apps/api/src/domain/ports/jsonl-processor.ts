import type { DatasetSchemaType, DatasetValidationReport } from '@adapterlab/contracts';
import type { ParsedDatasetRow } from '../datasets/jsonl.js';

export type JsonlValidationResult = {
  rows: ParsedDatasetRow[];
  report: DatasetValidationReport;
};

export interface JsonlProcessor {
  validateJsonlFile(
    path: string,
    schemaType: DatasetSchemaType,
    options?: { maxRows: number },
  ): Promise<JsonlValidationResult>;
  writeCanonicalJsonl(
    path: string,
    rows: ParsedDatasetRow[],
  ): Promise<{ checksum: string; sizeBytes: number }>;
}
