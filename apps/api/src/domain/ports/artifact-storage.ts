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

export type PutOptions = {
  maxBytes?: number | null;
  expectedChecksumSha256?: string | null;
};

export interface ArtifactStorage {
  put(key: string, source: Readable, options?: PutOptions): Promise<StoredArtifact>;
  putFile(key: string, sourcePath: string): Promise<StoredArtifact>;
  get(key: string): Promise<Readable>;
  readFile(key: string): Promise<Buffer>;
  checksumLocalFile(path: string): Promise<{ checksum: string; sizeBytes: number }>;
  stat(key: string): Promise<ArtifactMetadata>;
  delete(key: string): Promise<void>;
  absolutePathFor(key: string): string;
  createStagingPath(prefix: string): Promise<string>;
  createWorkDir(prefix: string): Promise<string>;
  removeTree(path: string): Promise<void>;
  copyTree(sourceAbsolutePath: string, destinationKey: string): Promise<void>;
  writeFile(absolutePath: string, data: Buffer | string): Promise<void>;
  mkdirp(absolutePath: string): Promise<void>;
  cleanupAgedChildDirs(
    relativeRoot: string,
    olderThanMs: number,
    dryRun: boolean,
  ): Promise<{ count: number; bytes: number }>;
}
