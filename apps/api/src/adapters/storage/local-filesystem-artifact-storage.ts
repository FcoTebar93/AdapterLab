import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { access, cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import type {
  ArtifactMetadata,
  ArtifactStorage,
  PutOptions,
  StoredArtifact,
} from '../../domain/ports/artifact-storage.js';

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

  async createWorkDir(prefix: string): Promise<string> {
    const workDir = join(this.rootDir, 'staging', prefix);
    await mkdir(workDir, { recursive: true });
    return workDir;
  }

  async removeTree(path: string): Promise<void> {
    await rm(path, { recursive: true, force: true });
  }

  async copyTree(sourceAbsolutePath: string, destinationKey: string): Promise<void> {
    const dest = this.absolutePathFor(destinationKey);
    await mkdir(dirname(dest), { recursive: true });
    await rm(dest, { recursive: true, force: true });
    await cp(sourceAbsolutePath, dest, { recursive: true });
  }

  async writeFile(absolutePath: string, data: Buffer | string): Promise<void> {
    await mkdir(dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, data);
  }

  async mkdirp(absolutePath: string): Promise<void> {
    await mkdir(absolutePath, { recursive: true });
  }

  async put(key: string, source: Readable, options?: PutOptions): Promise<StoredArtifact> {
    const absolutePath = this.absolutePathFor(key);
    await mkdir(dirname(absolutePath), { recursive: true });
    const tempPath = `${absolutePath}.${randomUUID()}.tmp`;
    const hash = createHash('sha256');
    let sizeBytes = 0;

    try {
      await pipeline(
        source,
        async function* (readable) {
          for await (const chunk of readable) {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            sizeBytes += buffer.length;
            if (options?.maxBytes && sizeBytes > options.maxBytes) {
              throw new Error('Upload exceeds maxBytes');
            }
            hash.update(buffer);
            yield buffer;
          }
        },
        createWriteStream(tempPath),
      );

      const checksumSha256 = hash.digest('hex');
      if (options?.expectedChecksumSha256 && options.expectedChecksumSha256 !== checksumSha256) {
        throw new Error('Upload checksum mismatch');
      }

      await rename(tempPath, absolutePath);
      return {
        key,
        absolutePath,
        sizeBytes,
        checksumSha256,
      };
    } catch (error) {
      await rm(tempPath, { force: true });
      throw error;
    }
  }

  async putFile(key: string, sourcePath: string): Promise<StoredArtifact> {
    return this.put(key, createReadStream(sourcePath));
  }

  async get(key: string): Promise<Readable> {
    const absolutePath = this.absolutePathFor(key);
    await access(absolutePath);
    return createReadStream(absolutePath);
  }

  async readFile(key: string): Promise<Buffer> {
    return readFile(this.absolutePathFor(key));
  }

  async checksumLocalFile(path: string): Promise<{ checksum: string; sizeBytes: number }> {
    return sha256File(path);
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

  async cleanupAgedChildDirs(
    relativeRoot: string,
    olderThanMs: number,
    dryRun: boolean,
  ): Promise<{ count: number; bytes: number }> {
    const root = this.absolutePathFor(relativeRoot);
    return removeAgedChildDirs(root, olderThanMs, dryRun);
  }
}

async function dirSizeBytes(path: string): Promise<number> {
  try {
    const info = await stat(path);
    if (info.isFile()) return info.size;
    if (!info.isDirectory()) return 0;
    const entries = await readdir(path, { withFileTypes: true });
    let total = 0;
    for (const entry of entries) {
      total += await dirSizeBytes(join(path, entry.name));
    }
    return total;
  } catch {
    return 0;
  }
}

async function removeAgedChildDirs(
  root: string,
  olderThanMs: number,
  dryRun: boolean,
): Promise<{ count: number; bytes: number }> {
  let count = 0;
  let bytes = 0;
  let entries: Dirent[] = [];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return { count, bytes };
  }
  const cutoff = Date.now() - olderThanMs;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = join(root, entry.name);
    try {
      const info = await stat(full);
      if (info.mtimeMs > cutoff) continue;
      const size = await dirSizeBytes(full);
      if (!dryRun) {
        await rm(full, { recursive: true, force: true });
      }
      count += 1;
      bytes += size;
    } catch {
      continue;
    }
  }
  return { count, bytes };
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
