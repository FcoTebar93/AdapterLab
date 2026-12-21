import type { ArtifactRecord } from '../artifacts/artifact-record.js';

export type ArtifactInsert = {
  id?: string;
  projectId: string;
  ownerType: string;
  ownerId: string;
  kind: string;
  storageKey: string;
  filename: string;
  contentType: string | null;
  format: string | null;
  checksumSha256: string;
  sizeBytes: number;
  createdAt?: Date;
};

export interface ArtifactRepository {
  findById(id: string): Promise<ArtifactRecord | null>;
  listByOwner(ownerType: string, ownerId: string): Promise<ArtifactRecord[]>;
  insert(values: ArtifactInsert): Promise<ArtifactRecord>;
  deleteByOwner(ownerType: string, ownerId: string): Promise<void>;
}
