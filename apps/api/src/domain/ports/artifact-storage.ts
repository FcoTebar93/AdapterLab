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
