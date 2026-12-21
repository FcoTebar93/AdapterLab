import { and, desc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { computeTargets, type ComputeTargetRow } from '../../../db/schema/index.js';
import type { ComputeTargetRecord } from '../../../domain/compute/compute-target-record.js';
import type { ComputeTargetRepository } from '../../../domain/ports/compute-target-repository.js';
import type { DrizzleExecutor } from './executor.js';

function mapRow(row: ComputeTargetRow): ComputeTargetRecord {
  return {
    id: row.id,
    projectId: row.projectId ?? null,
    name: row.name,
    providerType: row.providerType,
    status: row.status,
    capabilitiesJson: row.capabilitiesJson ?? {},
    lastHeartbeatAt: row.lastHeartbeatAt ?? null,
    agentTokenHash: row.agentTokenHash ?? null,
    tokenPrefix: row.tokenPrefix ?? null,
    revokedAt: row.revokedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleComputeTargetRepository implements ComputeTargetRepository {
  constructor(private readonly db: DrizzleExecutor) {}

  async list(): Promise<ComputeTargetRecord[]> {
    const rows = await this.db.select().from(computeTargets).orderBy(desc(computeTargets.createdAt));
    return rows.map(mapRow);
  }

  async findById(id: string): Promise<ComputeTargetRecord | null> {
    const [row] = await this.db.select().from(computeTargets).where(eq(computeTargets.id, id)).limit(1);
    return row ? mapRow(row) : null;
  }

  async getLocal(): Promise<ComputeTargetRecord | null> {
    const [row] = await this.db
      .select()
      .from(computeTargets)
      .where(and(eq(computeTargets.providerType, 'LOCAL'), isNull(computeTargets.projectId)))
      .orderBy(desc(computeTargets.createdAt))
      .limit(1);
    return row ? mapRow(row) : null;
  }

  async ensureLocal(name: string): Promise<ComputeTargetRecord> {
    const existing = await this.getLocal();
    if (existing) return existing;
    const [created] = await this.db
      .insert(computeTargets)
      .values({
        name,
        providerType: 'LOCAL',
        status: 'OFFLINE',
        capabilitiesJson: {},
        projectId: null,
      })
      .returning();
    if (!created) throw new Error('Failed to seed local compute target');
    return mapRow(created);
  }

  async insertRemote(values: {
    id: string;
    projectId: string | null;
    name: string;
    agentTokenHash: string;
    tokenPrefix: string;
    createdAt: Date;
    updatedAt: Date;
  }): Promise<ComputeTargetRecord> {
    const [row] = await this.db
      .insert(computeTargets)
      .values({
        ...values,
        providerType: 'REMOTE_AGENT',
        status: 'OFFLINE',
        capabilitiesJson: {},
        revokedAt: null,
      })
      .returning();
    if (!row) throw new Error('Failed to register remote agent');
    return mapRow(row);
  }

  async revoke(id: string, now: Date): Promise<ComputeTargetRecord | null> {
    const [updated] = await this.db
      .update(computeTargets)
      .set({
        status: 'REVOKED',
        revokedAt: now,
        agentTokenHash: null,
        updatedAt: now,
      })
      .where(eq(computeTargets.id, id))
      .returning();
    return updated ? mapRow(updated) : null;
  }

  async findByTokenHash(hash: string): Promise<ComputeTargetRecord | null> {
    const [row] = await this.db
      .select()
      .from(computeTargets)
      .where(
        and(
          eq(computeTargets.providerType, 'REMOTE_AGENT'),
          eq(computeTargets.agentTokenHash, hash),
          isNull(computeTargets.revokedAt),
        ),
      )
      .limit(1);
    return row ? mapRow(row) : null;
  }

  async markStale(cutoff: Date, now: Date): Promise<number> {
    const result = await this.db
      .update(computeTargets)
      .set({ status: 'OFFLINE', updatedAt: now })
      .where(
        and(
          eq(computeTargets.providerType, 'REMOTE_AGENT'),
          isNull(computeTargets.revokedAt),
          sql`${computeTargets.status} in ('AVAILABLE', 'BUSY')`,
          or(isNull(computeTargets.lastHeartbeatAt), lt(computeTargets.lastHeartbeatAt, cutoff)),
        ),
      )
      .returning({ id: computeTargets.id });
    return result.length;
  }

  async updateHeartbeat(
    id: string,
    patch: {
      status: string;
      capabilitiesJson: Record<string, unknown>;
      lastHeartbeatAt: Date;
      updatedAt: Date;
      name?: string;
    },
  ): Promise<ComputeTargetRecord | null> {
    const [updated] = await this.db
      .update(computeTargets)
      .set(patch)
      .where(eq(computeTargets.id, id))
      .returning();
    return updated ? mapRow(updated) : null;
  }

  async markBusy(id: string, now: Date): Promise<void> {
    await this.db
      .update(computeTargets)
      .set({ status: 'BUSY', updatedAt: now, lastHeartbeatAt: now })
      .where(eq(computeTargets.id, id));
  }

  async markAvailable(id: string, now: Date): Promise<void> {
    await this.db
      .update(computeTargets)
      .set({ status: 'AVAILABLE', updatedAt: now, lastHeartbeatAt: now })
      .where(eq(computeTargets.id, id));
  }
}
