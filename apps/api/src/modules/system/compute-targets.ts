import type {
  ComputeTargetSummary,
  HardwareCapabilities,
  LocalHeartbeatRequest,
  LocalHeartbeatResponse,
} from '@adapterlab/contracts';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { AppDatabase } from '../../db/client.js';
import { computeTargets, type ComputeTargetRow } from '../../db/schema/index.js';

export const LOCAL_COMPUTE_TARGET_NAME = 'Local machine';

function toIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export function mapComputeTarget(row: ComputeTargetRow): ComputeTargetSummary {
  return {
    id: row.id,
    name: row.name,
    providerType: (row.providerType === 'REMOTE_AGENT' ? 'REMOTE_AGENT' : 'LOCAL') as
      | 'LOCAL'
      | 'REMOTE_AGENT',
    status: row.status as ComputeTargetSummary['status'],
    lastHeartbeatAt: toIso(row.lastHeartbeatAt),
  };
}

export async function ensureLocalComputeTarget(db: AppDatabase): Promise<ComputeTargetRow> {
  const [existing] = await db
    .select()
    .from(computeTargets)
    .where(and(eq(computeTargets.providerType, 'LOCAL'), isNull(computeTargets.projectId)))
    .orderBy(desc(computeTargets.createdAt))
    .limit(1);

  if (existing) {
    return existing;
  }

  const [created] = await db
    .insert(computeTargets)
    .values({
      name: LOCAL_COMPUTE_TARGET_NAME,
      providerType: 'LOCAL',
      status: 'OFFLINE',
      capabilitiesJson: {},
      projectId: null,
    })
    .returning();

  if (!created) {
    throw new Error('Failed to seed local compute target');
  }

  return created;
}

export async function getLocalComputeTarget(db: AppDatabase): Promise<ComputeTargetRow | null> {
  const [row] = await db
    .select()
    .from(computeTargets)
    .where(and(eq(computeTargets.providerType, 'LOCAL'), isNull(computeTargets.projectId)))
    .orderBy(desc(computeTargets.createdAt))
    .limit(1);
  return row ?? null;
}

export function parseStoredHardware(
  capabilitiesJson: Record<string, unknown>,
): HardwareCapabilities | null {
  if (!capabilitiesJson || typeof capabilitiesJson !== 'object') {
    return null;
  }
  if (!('probedAt' in capabilitiesJson) || !('cuda' in capabilitiesJson)) {
    return null;
  }
  return capabilitiesJson as HardwareCapabilities;
}

export async function applyLocalHeartbeat(
  db: AppDatabase,
  input: LocalHeartbeatRequest,
): Promise<LocalHeartbeatResponse> {
  const now = new Date();
  const status = input.status ?? 'AVAILABLE';
  const existing = await ensureLocalComputeTarget(db);

  const [updated] = await db
    .update(computeTargets)
    .set({
      status,
      capabilitiesJson: input.capabilities,
      lastHeartbeatAt: now,
      updatedAt: now,
      name: LOCAL_COMPUTE_TARGET_NAME,
    })
    .where(eq(computeTargets.id, existing.id))
    .returning();

  if (!updated) {
    throw new Error('Failed to update local compute target heartbeat');
  }

  return { computeTarget: mapComputeTarget(updated) };
}
