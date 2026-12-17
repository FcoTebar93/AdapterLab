import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildDeterministicZip, contentFingerprintForFiles, sha256Buffer } from '../src/modules/adapters/zip.js';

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
});
