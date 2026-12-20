import type {
  AgentHeartbeatRequest,
  AgentJobSummary,
  AgentTrainingRunUpdate,
  ComputeTarget,
} from '@adapterlab/contracts';
import { and, asc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '../../db/client.js';
import {
  computeTargets,
  jobEvents,
  jobMetrics,
  jobs,
  trainingRuns,
  type ComputeTargetRow,
} from '../../db/schema/index.js';
import {
  AgentAuthError,
  AgentValidationError,
  mapComputeTargetFull,
  mapJobSummary,
  requireAgentJob,
} from './agent-shared.js';

async function expireStaleAgentJobLeases(
  db: AppDatabase,
  agentId: string,
  now: Date,
  staleJobLeaseSeconds: number,
): Promise<void> {
  await db
    .update(jobs)
    .set({
      leaseExpiresAt: new Date(now.getTime() - 1000),
      updatedAt: now,
    })
    .where(
      and(
        eq(jobs.computeTargetId, agentId),
        eq(jobs.workerId, `agent:${agentId}`),
        sql`${jobs.status} not in ('SUCCEEDED', 'FAILED', 'CANCELLED')`,
        lt(jobs.heartbeatAt, new Date(now.getTime() - staleJobLeaseSeconds * 1000)),
      ),
    );
}

export async function agentHeartbeat(
  db: AppDatabase,
  agent: ComputeTargetRow,
  input: AgentHeartbeatRequest,
  staleJobLeaseSeconds: number,
): Promise<{ computeTarget: ComputeTarget; serverTime: string }> {
  const now = new Date();
  const status = input.status ?? 'AVAILABLE';

  if (status === 'OFFLINE' || status === 'AVAILABLE') {
    await expireStaleAgentJobLeases(db, agent.id, now, staleJobLeaseSeconds);
  }

  const [updated] = await db
    .update(computeTargets)
    .set({
      status,
      capabilitiesJson: input.capabilities,
      lastHeartbeatAt: now,
      updatedAt: now,
    })
    .where(eq(computeTargets.id, agent.id))
    .returning();

  if (!updated) throw new Error('Failed to update agent heartbeat');
  return { computeTarget: mapComputeTargetFull(updated), serverTime: now.toISOString() };
}

export async function claimNextAgentJob(
  db: AppDatabase,
  agent: ComputeTargetRow,
  leaseSeconds: number,
): Promise<AgentJobSummary | null> {
  if (agent.status === 'REVOKED' || agent.revokedAt) {
    throw new AgentAuthError('Agent is revoked');
  }
  const now = new Date();
  const lease = new Date(now.getTime() + leaseSeconds * 1000);
  const workerId = `agent:${agent.id}`;

  const candidates = await db
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.computeTargetId, agent.id),
        or(
          eq(jobs.status, 'QUEUED'),
          and(
            sql`${jobs.status} in ('PREPARING', 'RUNNING', 'FINALIZING')`,
            or(isNull(jobs.leaseExpiresAt), lt(jobs.leaseExpiresAt, now)),
          ),
        ),
      ),
    )
    .orderBy(asc(jobs.createdAt))
    .limit(5);

  for (const candidate of candidates) {
    if (candidate.attempt >= candidate.maxAttempts && candidate.status !== 'QUEUED') {
      continue;
    }
    const [claimed] = await db
      .update(jobs)
      .set({
        status: candidate.status === 'QUEUED' ? 'PREPARING' : candidate.status,
        workerId,
        attempt: candidate.status === 'QUEUED' ? candidate.attempt + 1 : candidate.attempt,
        heartbeatAt: now,
        leaseExpiresAt: lease,
        startedAt: candidate.startedAt ?? now,
        updatedAt: now,
      })
      .where(
        and(
          eq(jobs.id, candidate.id),
          eq(jobs.status, candidate.status),
          or(
            isNull(jobs.workerId),
            eq(jobs.workerId, workerId),
            isNull(jobs.leaseExpiresAt),
            lt(jobs.leaseExpiresAt, now),
          ),
        ),
      )
      .returning();

    if (claimed) {
      await db
        .update(computeTargets)
        .set({ status: 'BUSY', updatedAt: now, lastHeartbeatAt: now })
        .where(eq(computeTargets.id, agent.id));
      return mapJobSummary(claimed);
    }
  }
  return null;
}

export async function updateAgentJobStatus(
  db: AppDatabase,
  agent: ComputeTargetRow,
  jobId: string,
  status: string,
  errorCode?: string | null,
  errorMessage?: string | null,
): Promise<AgentJobSummary> {
  const job = await requireAgentJob(db, agent, jobId);
  const now = new Date();
  const terminal = ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(status);
  const [updated] = await db
    .update(jobs)
    .set({
      status,
      errorCode: errorCode ?? job.errorCode,
      errorMessage: errorMessage ?? job.errorMessage,
      finishedAt: terminal ? now : job.finishedAt,
      leaseExpiresAt: terminal ? null : job.leaseExpiresAt,
      heartbeatAt: now,
      updatedAt: now,
    })
    .where(eq(jobs.id, jobId))
    .returning();
  if (!updated) throw new Error('Failed to update job status');

  const events = await db.select({ sequence: jobEvents.sequence }).from(jobEvents).where(eq(jobEvents.jobId, jobId));
  const next = events.reduce((max, item) => Math.max(max, item.sequence), 0) + 1;
  await db.insert(jobEvents).values({
    jobId,
    eventType: 'STATE_CHANGED',
    sequence: next,
    payloadJson: { status, errorCode: errorCode ?? null, errorMessage: errorMessage ?? null },
  });

  if (terminal) {
    await db
      .update(computeTargets)
      .set({ status: 'AVAILABLE', updatedAt: now, lastHeartbeatAt: now })
      .where(eq(computeTargets.id, agent.id));
  }
  return mapJobSummary(updated);
}

export async function appendAgentJobEvent(
  db: AppDatabase,
  agent: ComputeTargetRow,
  jobId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await requireAgentJob(db, agent, jobId);
  const events = await db.select({ sequence: jobEvents.sequence }).from(jobEvents).where(eq(jobEvents.jobId, jobId));
  const next = events.reduce((max, item) => Math.max(max, item.sequence), 0) + 1;
  await db.insert(jobEvents).values({
    jobId,
    eventType,
    sequence: next,
    payloadJson: payload,
  });
  await db
    .update(jobs)
    .set({ heartbeatAt: new Date(), updatedAt: new Date() })
    .where(eq(jobs.id, jobId));
}

export async function appendAgentMetric(
  db: AppDatabase,
  agent: ComputeTargetRow,
  jobId: string,
  metricName: string,
  metricValue: number,
  step?: number | null,
  epoch?: number | null,
): Promise<void> {
  await requireAgentJob(db, agent, jobId);
  await db.insert(jobMetrics).values({
    jobId,
    metricName,
    metricValue,
    step: step ?? null,
    epoch: epoch ?? null,
  });
}

export async function updateAgentTrainingRun(
  db: AppDatabase,
  agent: ComputeTargetRow,
  trainingRunId: string,
  input: AgentTrainingRunUpdate,
): Promise<void> {
  const [run] = await db.select().from(trainingRuns).where(eq(trainingRuns.id, trainingRunId)).limit(1);
  if (!run) throw new AgentValidationError(`Training run not found: ${trainingRunId}`);
  if (!run.jobId) throw new AgentValidationError('Training run has no job');
  await requireAgentJob(db, agent, run.jobId);

  const now = new Date();
  await db
    .update(trainingRuns)
    .set({
      status: input.status,
      environmentJson:
        input.environment === undefined
          ? run.environmentJson
          : (input.environment as typeof run.environmentJson),
      failureCode: input.failureCode ?? run.failureCode,
      failureMessage: input.failureMessage ?? run.failureMessage,
      startedAt: input.started ? (run.startedAt ?? now) : run.startedAt,
      finishedAt: input.finished ? now : run.finishedAt,
      updatedAt: now,
    })
    .where(eq(trainingRuns.id, trainingRunId));
}
