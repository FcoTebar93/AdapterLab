import { eq } from 'drizzle-orm';
import { artifactGrants, type ArtifactGrantRow } from '../../../db/schema/index.js';
import type { ArtifactGrantRecord } from '../../../domain/compute/compute-target-record.js';
import type { ArtifactGrantRepository } from '../../../domain/ports/artifact-grant-repository.js';
import type { DrizzleExecutor } from './executor.js';

function mapRow(row: ArtifactGrantRow): ArtifactGrantRecord {
  return {
    id: row.id,
    computeTargetId: row.computeTargetId,
    jobId: row.jobId,
    storageKey: row.storageKey,
    direction: row.direction,
    tokenHash: row.tokenHash,
    expectedChecksumSha256: row.expectedChecksumSha256 ?? null,
    maxBytes: row.maxBytes ?? null,
    expiresAt: row.expiresAt,
    usedAt: row.usedAt ?? null,
    createdAt: row.createdAt,
  };
}

export class DrizzleArtifactGrantRepository implements ArtifactGrantRepository {
  constructor(private readonly db: DrizzleExecutor) {}

  async insert(values: {
    id: string;
    computeTargetId: string;
    jobId: string;
    storageKey: string;
    direction: string;
    tokenHash: string;
    expectedChecksumSha256: string | null;
    maxBytes: number | null;
    expiresAt: Date;
  }): Promise<void> {
    await this.db.insert(artifactGrants).values(values);
  }

  async findByTokenHash(hash: string): Promise<ArtifactGrantRecord | null> {
    const [row] = await this.db
      .select()
      .from(artifactGrants)
      .where(eq(artifactGrants.tokenHash, hash))
      .limit(1);
    return row ? mapRow(row) : null;
  }

  async markUsed(id: string, usedAt: Date): Promise<void> {
    await this.db.update(artifactGrants).set({ usedAt }).where(eq(artifactGrants.id, id));
  }
}
