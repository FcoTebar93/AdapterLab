import type { DatasetSchemaType } from '@adapterlab/contracts';
import type { ParsedDatasetRow } from '../../domain/datasets/jsonl.js';
import type { JsonlProcessor, JsonlValidationResult } from '../../domain/ports/jsonl-processor.js';
import { validateJsonlFile, writeCanonicalJsonl } from './validate-jsonl.js';

export class FilesystemJsonlProcessor implements JsonlProcessor {
  validateJsonlFile(
    path: string,
    schemaType: DatasetSchemaType,
    options: { maxRows: number } = { maxRows: 500_000 },
  ): Promise<JsonlValidationResult> {
    return validateJsonlFile(path, schemaType, options);
  }

  writeCanonicalJsonl(
    path: string,
    rows: ParsedDatasetRow[],
  ): Promise<{ checksum: string; sizeBytes: number }> {
    return writeCanonicalJsonl(path, rows);
  }
}
