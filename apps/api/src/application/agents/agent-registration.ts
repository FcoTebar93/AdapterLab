import type {
  ComputeTarget,
  RegisterRemoteAgentRequest,
  RegisterRemoteAgentResponse,
} from '@adapterlab/contracts';
import { and, desc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { AppDatabase } from '../../db/client.js';
import { computeTargets, projects, type ComputeTargetRow } from '../../db/schema/index.js';
import { generateAgentToken, hashToken } from '../../modules/agents/tokens.js';
import {
  AgentAuthError,
  AgentValidationError,
  mapComputeTargetFull,
} from './agent-shared.js';

export async function listComputeTargets(db: AppDatabase): Promise<ComputeTarget[]> {
  const rows = await db.select().from(computeTargets).orderBy(desc(computeTargets.createdAt));
  return rows.map(mapComputeTargetFull);
}

export async function registerRemoteAgent(
  db: AppDatabase,
  input: RegisterRemoteAgentRequest,
): Promise<RegisterRemoteAgentResponse> {
  const name = input.name.trim();
  if (!name) throw new AgentValidationError('Agent name is required');
  if (input.projectId) {
    const [project] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, input.projectId))
      .limit(1);
    if (!project) throw new AgentValidationError(`Project not found: ${input.projectId}`);
  }

  const token = generateAgentToken();
  const now = new Date();
  const [row] = await db
    .insert(computeTargets)
    .values({
      id: randomUUID(),
      projectId: input.projectId ?? null,
      name,
      providerType: 'REMOTE_AGENT',
      status: 'OFFLINE',
      capabilitiesJson: {},
      agentTokenHash: token.hash,
      tokenPrefix: token.prefix,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  if (!row) throw new Error('Failed to register remote agent');
  return { computeTarget: mapComputeTargetFull(row), agentToken: token.raw };
}

export async function revokeRemoteAgent(db: AppDatabase, id: string): Promise<ComputeTarget> {
  const [row] = await db.select().from(computeTargets).where(eq(computeTargets.id, id)).limit(1);
  if (!row) throw new AgentValidationError(`Compute target not found: ${id}`);
  if (row.providerType !== 'REMOTE_AGENT') {
    throw new AgentValidationError('Only REMOTE_AGENT targets can be revoked');
  }
  const now = new Date();
  const [updated] = await db
    .update(computeTargets)
    .set({
      status: 'REVOKED',
      revokedAt: now,
      agentTokenHash: null,
      updatedAt: now,
    })
    .where(eq(computeTargets.id, id))
    .returning();
  if (!updated) throw new Error('Failed to revoke agent');
  return mapComputeTargetFull(updated);
}

export async function authenticateAgent(
  db: AppDatabase,
  authorizationHeader: string | undefined,
): Promise<ComputeTargetRow> {
  if (!authorizationHeader?.startsWith('Bearer ')) {
    throw new AgentAuthError('Missing Bearer agent token');
  }
  const raw = authorizationHeader.slice('Bearer '.length).trim();
  if (!raw) throw new AgentAuthError('Empty agent token');
  const digest = hashToken(raw);
  const [row] = await db
    .select()
    .from(computeTargets)
    .where(
      and(
        eq(computeTargets.providerType, 'REMOTE_AGENT'),
        eq(computeTargets.agentTokenHash, digest),
        isNull(computeTargets.revokedAt),
      ),
    )
    .limit(1);
  if (!row) throw new AgentAuthError('Invalid or revoked agent token');
  return row;
}

export async function markStaleRemoteAgents(db: AppDatabase, staleAfterMs: number): Promise<number> {
  const cutoff = new Date(Date.now() - staleAfterMs);
  const result = await db
    .update(computeTargets)
    .set({ status: 'OFFLINE', updatedAt: new Date() })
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
