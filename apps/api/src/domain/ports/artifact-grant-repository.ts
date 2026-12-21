import type { ArtifactGrantRecord } from '../compute/compute-target-record.js';

export interface ArtifactGrantRepository {
  insert(values: {
    id: string;
    computeTargetId: string;
    jobId: string;
    storageKey: string;
    direction: string;
    tokenHash: string;
    expectedChecksumSha256: string | null;
    maxBytes: number | null;
    expiresAt: Date;
  }): Promise<void>;
  findByTokenHash(hash: string): Promise<ArtifactGrantRecord | null>;
  markUsed(id: string, usedAt: Date): Promise<void>;
}
