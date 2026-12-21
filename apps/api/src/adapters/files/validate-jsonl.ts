import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import type { DatasetSchemaType, DatasetValidationIssue } from '@adapterlab/contracts';
import {
  canonicalizeRecord,
  pushIssue,
  validateConversational,
  validatePromptCompletion,
  type JsonlValidationResult,
  type ParsedDatasetRow,
} from '../../domain/datasets/jsonl.js';

export type { JsonlValidationResult, ParsedDatasetRow };
export {
  canonicalizeRecord,
  contentFingerprintFor,
  splitRowsDeterministically,
} from '../../domain/datasets/jsonl.js';

export async function validateJsonlFile(
  path: string,
  schemaType: DatasetSchemaType,
  options: { maxRows: number } = { maxRows: 500_000 },
): Promise<JsonlValidationResult> {
  const stream = createReadStream(path, { encoding: 'utf8' });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  const rows: ParsedDatasetRow[] = [];
  const errors: DatasetValidationIssue[] = [];
  const warnings: DatasetValidationIssue[] = [];
  const seen = new Map<string, number>();
  const truncated = { value: false };
  let lineNumber = 0;
  let rejectedRows = 0;
  let duplicateRows = 0;

  for await (const rawLine of rl) {
    lineNumber += 1;
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(line) as unknown;
    } catch {
      rejectedRows += 1;
      pushIssue(errors, truncated, {
        line: lineNumber,
        code: 'INVALID_JSON',
        message: `Line ${lineNumber}: invalid JSON`,
      });
      continue;
    }

    const schemaError =
      schemaType === 'CONVERSATIONAL'
        ? validateConversational(parsed, lineNumber)
        : validatePromptCompletion(parsed, lineNumber);

    if (schemaError) {
      rejectedRows += 1;
      pushIssue(errors, truncated, {
        line: lineNumber,
        code: 'SCHEMA_VIOLATION',
        message: schemaError,
      });
      continue;
    }

    if (rows.length >= options.maxRows) {
      rejectedRows += 1;
      pushIssue(errors, truncated, {
        line: lineNumber,
        code: 'ROW_LIMIT',
        message: `Exceeded maximum accepted rows (${options.maxRows})`,
      });
      continue;
    }

    const canonical = canonicalizeRecord(schemaType, parsed);
    const canonicalLine = `${JSON.stringify(canonical)}\n`;
    const fingerprint = createHash('sha256').update(canonicalLine).digest('hex');
    const firstSeen = seen.get(fingerprint);
    if (firstSeen !== undefined) {
      duplicateRows += 1;
      pushIssue(warnings, truncated, {
        line: lineNumber,
        code: 'DUPLICATE_ROW',
        message: `Line ${lineNumber}: duplicate of line ${firstSeen}`,
      });
    } else {
      seen.set(fingerprint, lineNumber);
    }

    rows.push({ canonicalLine, fingerprint });
  }

  return {
    rows,
    report: {
      acceptedRows: rows.length,
      rejectedRows,
      duplicateRows,
      errors,
      warnings,
      truncated: truncated.value,
    },
  };
}

export async function writeCanonicalJsonl(
  path: string,
  rows: ParsedDatasetRow[],
): Promise<{ checksum: string; sizeBytes: number }> {
  const hash = createHash('sha256');
  let sizeBytes = 0;
  const stream = createWriteStream(path, { encoding: 'utf8' });
  for (const row of rows) {
    stream.write(row.canonicalLine);
    hash.update(row.canonicalLine);
    sizeBytes += Buffer.byteLength(row.canonicalLine, 'utf8');
  }
  await new Promise<void>((resolve, reject) => {
    stream.end(() => resolve());
    stream.on('error', reject);
  });
  return { checksum: hash.digest('hex'), sizeBytes };
}
