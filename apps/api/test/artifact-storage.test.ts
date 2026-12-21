import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalFilesystemArtifactStorage } from '../src/adapters/storage/local-filesystem-artifact-storage.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('LocalFilesystemArtifactStorage', () => {
  it('stores streams under generated keys with checksums', async () => {
    const root = await mkdtemp(join(tmpdir(), 'adapterlab-storage-'));
    tempDirs.push(root);
    const storage = new LocalFilesystemArtifactStorage(root);
    const stored = await storage.put(
      'projects/p1/datasets/d1/versions/v1/train.jsonl',
      Readable.from(['{"a":1}\n', '{"b":2}\n']),
    );

    expect(stored.sizeBytes).toBeGreaterThan(0);
    expect(stored.checksumSha256).toHaveLength(64);
    const body = await readFile(stored.absolutePath, 'utf8');
    expect(body).toContain('"a":1');

    const again = await storage.putFile(
      'projects/p1/datasets/d1/versions/v1/copy.jsonl',
      stored.absolutePath,
    );
    expect(again.checksumSha256).toBe(stored.checksumSha256);
  });

  it('rejects path traversal keys', async () => {
    const root = await mkdtemp(join(tmpdir(), 'adapterlab-storage-'));
    tempDirs.push(root);
    const storage = new LocalFilesystemArtifactStorage(root);
    const outside = join(root, '..', 'escape.txt');
    await writeFile(outside, 'nope');
    expect(() => storage.absolutePathFor('../escape.txt')).toThrow(/parent path|relative/i);
    await expect(storage.put('../escape.txt', createReadStream(outside))).rejects.toThrow();
  });
});
