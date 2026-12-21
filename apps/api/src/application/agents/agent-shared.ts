import type { AgentJobSummary, ComputeTarget } from '@adapterlab/contracts';
import type { ComputeTargetRecord } from '../../domain/compute/compute-target-record.js';
import type { JobRecord } from '../../domain/jobs/job-record.js';
import type { JobRepository } from '../../domain/ports/job-repository.js';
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

export function mapComputeTargetFull(row: ComputeTargetRecord): ComputeTarget {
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

export function mapJobSummary(row: JobRecord): AgentJobSummary {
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
  jobs: JobRepository,
  agent: ComputeTargetRecord,
  jobId: string,
): Promise<JobRecord> {
  const job = await jobs.findById(jobId);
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
