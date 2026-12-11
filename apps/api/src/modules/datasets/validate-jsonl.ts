import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import type {
  DatasetSchemaType,
  DatasetValidationIssue,
  DatasetValidationReport,
} from '@adapterlab/contracts';

const MAX_REPORTED_ISSUES = 50;
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant']);

export type ParsedDatasetRow = {
  canonicalLine: string;
  fingerprint: string;
};

export type JsonlValidationResult = {
  rows: ParsedDatasetRow[];
  report: DatasetValidationReport;
};

function pushIssue(
  list: DatasetValidationIssue[],
  truncated: { value: boolean },
  issue: DatasetValidationIssue,
): void {
  if (list.length >= MAX_REPORTED_ISSUES) {
    truncated.value = true;
    return;
  }
  list.push(issue);
}

function validateConversational(value: unknown, line: number): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return `Line ${line}: expected a JSON object`;
  }
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.messages)) {
    return `Line ${line}: conversational rows require a messages array`;
  }
  if (record.messages.length === 0) {
    return `Line ${line}: messages must not be empty`;
  }

  let hasUser = false;
  let hasAssistant = false;
  for (const [index, message] of record.messages.entries()) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return `Line ${line}: message ${index + 1} must be an object`;
    }
    const msg = message as Record<string, unknown>;
    if (typeof msg.role !== 'string' || !ALLOWED_ROLES.has(msg.role)) {
      return `Line ${line}: message ${index + 1} has unsupported role`;
    }
    if (typeof msg.content !== 'string' || msg.content.trim().length === 0) {
      return `Line ${line}: message ${index + 1} content must be non-empty text`;
    }
    if (msg.role === 'user') hasUser = true;
    if (msg.role === 'assistant') hasAssistant = true;
  }

  if (!hasUser || !hasAssistant) {
    return `Line ${line}: conversational rows need at least one user and one assistant message`;
  }
  return null;
}

function validatePromptCompletion(value: unknown, line: number): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return `Line ${line}: expected a JSON object`;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.prompt !== 'string' || record.prompt.trim().length === 0) {
    return `Line ${line}: prompt must be non-empty text`;
  }
  if (typeof record.completion !== 'string' || record.completion.trim().length === 0) {
    return `Line ${line}: completion must be non-empty text`;
  }
  return null;
}

export function canonicalizeRecord(
  schemaType: DatasetSchemaType,
  value: unknown,
): Record<string, unknown> {
  if (schemaType === 'CONVERSATIONAL') {
    const record = value as { messages: Array<{ role: string; content: string }> };
    return {
      messages: record.messages.map((message) => ({
        role: message.role,
        content: message.content,
      })),
    };
  }
  const record = value as { prompt: string; completion: string };
  return {
    prompt: record.prompt,
    completion: record.completion,
  };
}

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

/** Deterministic split using SHA-256 of fingerprint+seed — stable across platforms. */
export function splitRowsDeterministically(
  rows: ParsedDatasetRow[],
  validationRatio: number,
  seed: number,
): { train: ParsedDatasetRow[]; validation: ParsedDatasetRow[] } {
  if (rows.length < 2) {
    return { train: rows, validation: [] };
  }

  const indexed = rows.map((row, index) => {
    const score = createHash('sha256')
      .update(`${seed}:${row.fingerprint}:${index}`)
      .digest();
    return { row, score: score.readUInt32BE(0) };
  });
  indexed.sort((a, b) => a.score - b.score || a.row.fingerprint.localeCompare(b.row.fingerprint));

  const validationCount = Math.max(1, Math.min(rows.length - 1, Math.round(rows.length * validationRatio)));
  const validation = indexed.slice(0, validationCount).map((item) => item.row);
  const train = indexed.slice(validationCount).map((item) => item.row);
  return { train, validation };
}

export function contentFingerprintFor(
  schemaType: DatasetSchemaType,
  splitMode: string,
  validationRatio: number | null,
  seed: number | null,
  trainRows: ParsedDatasetRow[],
  validationRows: ParsedDatasetRow[],
): string {
  const hash = createHash('sha256');
  hash.update(`schema=${schemaType}\n`);
  hash.update(`split=${splitMode}\n`);
  hash.update(`ratio=${validationRatio ?? ''}\n`);
  hash.update(`seed=${seed ?? ''}\n`);
  hash.update('train\n');
  for (const row of trainRows) {
    hash.update(row.canonicalLine);
  }
  hash.update('validation\n');
  for (const row of validationRows) {
    hash.update(row.canonicalLine);
  }
  return hash.digest('hex');
}
