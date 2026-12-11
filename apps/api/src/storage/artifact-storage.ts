import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { access, mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';

export type StoredArtifact = {
  key: string;
  absolutePath: string;
  sizeBytes: number;
  checksumSha256: string;
};

export type ArtifactMetadata = {
  key: string;
  absolutePath: string;
  sizeBytes: number;
};

export interface ArtifactStorage {
  put(key: string, source: Readable): Promise<StoredArtifact>;
  putFile(key: string, sourcePath: string): Promise<StoredArtifact>;
  get(key: string): Promise<Readable>;
  stat(key: string): Promise<ArtifactMetadata>;
  delete(key: string): Promise<void>;
  absolutePathFor(key: string): string;
  createStagingPath(prefix: string): Promise<string>;
}

function assertSafeRelativeKey(key: string): void {
  if (!key || key.includes('\0')) {
    throw new Error('Invalid storage key');
  }
  if (key.startsWith('/') || key.startsWith('\\') || /^[a-zA-Z]:/.test(key)) {
    throw new Error('Storage key must be relative');
  }
  const segments = key.split(/[/\\]/);
  if (segments.some((segment) => segment === '..')) {
    throw new Error('Storage key must not contain parent path segments');
  }
}

export class LocalFilesystemArtifactStorage implements ArtifactStorage {
  constructor(private readonly rootDir: string) {}

  absolutePathFor(key: string): string {
    assertSafeRelativeKey(key);
    const absolute = resolve(this.rootDir, ...key.split(/[/\\]/));
    const root = resolve(this.rootDir) + sep;
    if (absolute !== resolve(this.rootDir) && !absolute.startsWith(root)) {
      throw new Error('Storage key escapes artifact root');
    }
    return absolute;
  }

  async createStagingPath(prefix: string): Promise<string> {
    const stagingDir = join(this.rootDir, 'staging', prefix);
    await mkdir(stagingDir, { recursive: true });
    return join(stagingDir, `${randomUUID()}.part`);
  }

  async put(key: string, source: Readable): Promise<StoredArtifact> {
    const absolutePath = this.absolutePathFor(key);
    await mkdir(dirname(absolutePath), { recursive: true });
    const tempPath = `${absolutePath}.${randomUUID()}.tmp`;
    const hash = createHash('sha256');
    let sizeBytes = 0;

    await pipeline(
      source,
      async function* (readable) {
        for await (const chunk of readable) {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          sizeBytes += buffer.length;
          hash.update(buffer);
          yield buffer;
        }
      },
      createWriteStream(tempPath),
    );

    await rename(tempPath, absolutePath);
    return {
      key,
      absolutePath,
      sizeBytes,
      checksumSha256: hash.digest('hex'),
    };
  }

  async putFile(key: string, sourcePath: string): Promise<StoredArtifact> {
    return this.put(key, createReadStream(sourcePath));
  }

  async get(key: string): Promise<Readable> {
    const absolutePath = this.absolutePathFor(key);
    await access(absolutePath);
    return createReadStream(absolutePath);
  }

  async stat(key: string): Promise<ArtifactMetadata> {
    const absolutePath = this.absolutePathFor(key);
    const info = await stat(absolutePath);
    return {
      key,
      absolutePath,
      sizeBytes: info.size,
    };
  }

  async delete(key: string): Promise<void> {
    const absolutePath = this.absolutePathFor(key);
    await rm(absolutePath, { force: true });
  }
}

export async function sha256File(path: string): Promise<{ checksum: string; sizeBytes: number }> {
  const hash = createHash('sha256');
  let sizeBytes = 0;
  const stream = createReadStream(path);
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    sizeBytes += buffer.length;
    hash.update(buffer);
  }
  return { checksum: hash.digest('hex'), sizeBytes };
}
