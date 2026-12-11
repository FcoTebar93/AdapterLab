import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  contentFingerprintFor,
  splitRowsDeterministically,
  validateJsonlFile,
} from '../src/modules/datasets/validate-jsonl.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function writeTempJsonl(contents: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'adapterlab-jsonl-'));
  tempDirs.push(dir);
  const path = join(dir, 'data.jsonl');
  await writeFile(path, contents, 'utf8');
  return path;
}

describe('validateJsonlFile', () => {
  it('accepts conversational JSONL and reports duplicates', async () => {
    const row = JSON.stringify({
      messages: [
        { role: 'user', content: 'What is LoRA?' },
        { role: 'assistant', content: 'LoRA is low-rank adaptation.' },
      ],
    });
    const path = await writeTempJsonl(`${row}\n${row}\n`);
    const result = await validateJsonlFile(path, 'CONVERSATIONAL');
    expect(result.report.acceptedRows).toBe(2);
    expect(result.report.rejectedRows).toBe(0);
    expect(result.report.duplicateRows).toBe(1);
    expect(result.report.warnings[0]?.code).toBe('DUPLICATE_ROW');
  });

  it('rejects invalid prompt-completion rows with line numbers', async () => {
    const path = await writeTempJsonl(
      [
        JSON.stringify({ prompt: 'ok', completion: 'ok' }),
        '{not-json',
        JSON.stringify({ prompt: '', completion: 'x' }),
      ].join('\n'),
    );
    const result = await validateJsonlFile(path, 'PROMPT_COMPLETION');
    expect(result.report.acceptedRows).toBe(1);
    expect(result.report.rejectedRows).toBe(2);
    expect(result.report.errors.map((item) => item.line)).toEqual([2, 3]);
    expect(result.report.errors.every((item) => !item.message.includes('completion":'))).toBe(true);
  });
});

describe('deterministic split and fingerprint', () => {
  it('splits stably for the same seed', () => {
    const rows = Array.from({ length: 10 }, (_, index) => {
      const canonicalLine = `${JSON.stringify({ prompt: `p${index}`, completion: `c${index}` })}\n`;
      return {
        canonicalLine,
        fingerprint: createHash('sha256').update(canonicalLine).digest('hex'),
      };
    });

    const a = splitRowsDeterministically(rows, 0.2, 7);
    const b = splitRowsDeterministically(rows, 0.2, 7);
    expect(a.validation.map((row) => row.fingerprint)).toEqual(
      b.validation.map((row) => row.fingerprint),
    );
    expect(a.validation).toHaveLength(2);
    expect(a.train).toHaveLength(8);

    const fp1 = contentFingerprintFor('PROMPT_COMPLETION', 'DETERMINISTIC', 0.2, 7, a.train, a.validation);
    const fp2 = contentFingerprintFor('PROMPT_COMPLETION', 'DETERMINISTIC', 0.2, 7, b.train, b.validation);
    expect(fp1).toBe(fp2);
  });
});
