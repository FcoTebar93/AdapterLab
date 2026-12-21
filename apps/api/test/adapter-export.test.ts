import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildDeterministicZip,
  contentFingerprintForFiles,
  extractZipEntries,
  sha256Buffer,
} from '../src/domain/adapters/zip.js';
import { validatePeftImportFiles } from '../src/domain/adapters/peft-import.js';

describe('deterministic adapter ZIP', () => {
  it('produces identical bytes for the same entries regardless of input order', () => {
    const a = Buffer.from('adapter_config');
    const b = Buffer.from('weights-bytes');
    const first = buildDeterministicZip([
      { relativePath: 'adapter_model.safetensors', data: b },
      { relativePath: 'adapter_config.json', data: a },
    ]);
    const second = buildDeterministicZip([
      { relativePath: 'adapter_config.json', data: a },
      { relativePath: 'adapter_model.safetensors', data: b },
    ]);
    expect(sha256Buffer(first)).toBe(sha256Buffer(second));
    expect(first.equals(second)).toBe(true);
  });

  it('content fingerprint is order-independent', () => {
    const files = [
      {
        relativePath: 'b.bin',
        checksumSha256: createHash('sha256').update('b').digest('hex'),
        sizeBytes: 1,
      },
      {
        relativePath: 'a.json',
        checksumSha256: createHash('sha256').update('a').digest('hex'),
        sizeBytes: 1,
      },
    ];
    expect(contentFingerprintForFiles(files)).toBe(contentFingerprintForFiles([...files].reverse()));
  });

  it('round-trips deterministic ZIP entries', () => {
    const zip = buildDeterministicZip([
      { relativePath: 'adapter_config.json', data: Buffer.from('{"peft_type":"LORA"}') },
      { relativePath: 'adapter_model.safetensors', data: Buffer.from('weights') },
    ]);
    const extracted = extractZipEntries(zip);
    expect(extracted.map((entry) => entry.relativePath).sort()).toEqual([
      'adapter_config.json',
      'adapter_model.safetensors',
    ]);
    expect(extracted.find((entry) => entry.relativePath === 'adapter_model.safetensors')?.data.toString()).toBe(
      'weights',
    );
  });

  it('rejects ZIP path traversal', () => {
    const zip = buildDeterministicZip([{ relativePath: '../secret.txt', data: Buffer.from('nope') }]);
    expect(() => extractZipEntries(zip)).toThrow(/Unsafe ZIP path/);
  });
});

describe('PEFT adapter import validation', () => {
  const config = Buffer.from(
    JSON.stringify({
      peft_type: 'LORA',
      task_type: 'CAUSAL_LM',
      base_model_name_or_path: 'Qwen/Qwen2.5-0.5B-Instruct',
      r: 8,
      lora_alpha: 16,
    }),
  );

  it('accepts a LoRA config that matches the selected base model', () => {
    const result = validatePeftImportFiles(
      [
        { relativePath: 'adapter_config.json', data: config },
        { relativePath: 'adapter_model.safetensors', data: Buffer.from('weights') },
      ],
      'Qwen/Qwen2.5-0.5B-Instruct',
    );
    expect(result.adapterConfig.peft_type).toBe('LORA');
  });

  it('rejects a mismatched base model', () => {
    expect(() =>
      validatePeftImportFiles(
        [
          { relativePath: 'adapter_config.json', data: config },
          { relativePath: 'adapter_model.safetensors', data: Buffer.from('weights') },
        ],
        'meta-llama/Llama-3.2-1B-Instruct',
      ),
    ).toThrow(/does not match/);
  });
});
