import type { AgentJobSummary, ComputeTarget } from '@adapterlab/contracts';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../../db/client.js';
import { jobs, type ComputeTargetRow, type JobRow } from '../../db/schema/index.js';
import { toIso } from '../../domain/shared/time.js';

export class AgentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentValidationError';
  }
}

export class AgentAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentAuthError';
  }
}

export function mapComputeTargetFull(row: ComputeTargetRow): ComputeTarget {
  return {
    id: row.id,
    projectId: row.projectId ?? null,
    name: row.name,
    providerType: row.providerType === 'REMOTE_AGENT' ? 'REMOTE_AGENT' : 'LOCAL',
    status: row.status as ComputeTarget['status'],
    capabilities: row.capabilitiesJson ?? {},
    tokenPrefix: row.tokenPrefix ?? null,
    lastHeartbeatAt: toIso(row.lastHeartbeatAt),
    revokedAt: toIso(row.revokedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapJobSummary(row: JobRow): AgentJobSummary {
  return {
    id: row.id,
    projectId: row.projectId,
    kind: row.kind,
    status: row.status,
    schemaVersion: row.schemaVersion,
    payload: row.payloadJson as Record<string, unknown>,
    attempt: row.attempt,
    maxAttempts: row.maxAttempts,
    leaseExpiresAt: toIso(row.leaseExpiresAt),
  };
}

export async function requireAgentJob(
  db: AppDatabase,
  agent: ComputeTargetRow,
  jobId: string,
): Promise<JobRow> {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) throw new AgentValidationError(`Job not found: ${jobId}`);
  if (job.computeTargetId !== agent.id) {
    throw new AgentAuthError('Job is not assigned to this agent');
  }
  return job;
}

export function assertStorageKeyBelongsToJobProject(projectId: string, storageKey: string): void {
  const projectPrefix = `projects/${projectId}/`;
  if (!storageKey.startsWith(projectPrefix)) {
    throw new AgentValidationError('storageKey is outside the job project scope');
  }
}
