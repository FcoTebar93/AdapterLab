import { createHash } from 'node:crypto';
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

export function pushIssue(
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

export function validateConversational(value: unknown, line: number): string | null {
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

export function validatePromptCompletion(value: unknown, line: number): string | null {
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
