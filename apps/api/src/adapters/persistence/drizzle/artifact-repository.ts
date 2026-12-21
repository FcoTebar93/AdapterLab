import { and, asc, eq } from 'drizzle-orm';
import { artifacts, type ArtifactRow } from '../../../db/schema/index.js';
import type { ArtifactRecord } from '../../../domain/artifacts/artifact-record.js';
import type { ArtifactInsert, ArtifactRepository } from '../../../domain/ports/artifact-repository.js';
import type { DrizzleExecutor } from './executor.js';

function mapRow(row: ArtifactRow): ArtifactRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    ownerType: row.ownerType,
    ownerId: row.ownerId,
    kind: row.kind,
    storageKey: row.storageKey,
    filename: row.filename,
    contentType: row.contentType ?? null,
    format: row.format ?? null,
    checksumSha256: row.checksumSha256,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt,
  };
}

export class DrizzleArtifactRepository implements ArtifactRepository {
  constructor(private readonly db: DrizzleExecutor) {}

  async findById(id: string): Promise<ArtifactRecord | null> {
    const [row] = await this.db.select().from(artifacts).where(eq(artifacts.id, id)).limit(1);
    return row ? mapRow(row) : null;
  }

  async listByOwner(ownerType: string, ownerId: string): Promise<ArtifactRecord[]> {
    const rows = await this.db
      .select()
      .from(artifacts)
      .where(and(eq(artifacts.ownerType, ownerType), eq(artifacts.ownerId, ownerId)))
      .orderBy(asc(artifacts.kind));
    return rows.map(mapRow);
  }

  async insert(values: ArtifactInsert): Promise<ArtifactRecord> {
    const [row] = await this.db.insert(artifacts).values(values).returning();
    if (!row) throw new Error('Failed to persist artifact');
    return mapRow(row);
  }

  async deleteByOwner(ownerType: string, ownerId: string): Promise<void> {
    await this.db
      .delete(artifacts)
      .where(and(eq(artifacts.ownerType, ownerType), eq(artifacts.ownerId, ownerId)));
  }
}
