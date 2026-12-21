import { and, asc, desc, eq, gt, inArray, isNull, lt, max, or, sql } from 'drizzle-orm';
import {
  jobEvents,
  jobMetrics,
  jobs,
  type JobEventRow,
  type JobRow,
} from '../../../db/schema/index.js';
import type { JobEventRecord, JobRecord } from '../../../domain/jobs/job-record.js';
import type {
  JobEventInsert,
  JobInsert,
  JobRepository,
} from '../../../domain/ports/job-repository.js';
import type { DrizzleExecutor } from './executor.js';

function mapJob(row: JobRow): JobRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    kind: row.kind,
    status: row.status,
    payloadJson: row.payloadJson,
    schemaVersion: row.schemaVersion,
    attempt: row.attempt,
    maxAttempts: row.maxAttempts,
    idempotencyKey: row.idempotencyKey,
    computeTargetId: row.computeTargetId ?? null,
    deploymentId: row.deploymentId ?? null,
    workerId: row.workerId ?? null,
    heartbeatAt: row.heartbeatAt ?? null,
    leaseExpiresAt: row.leaseExpiresAt ?? null,
    cancelRequestedAt: row.cancelRequestedAt ?? null,
    startedAt: row.startedAt ?? null,
    finishedAt: row.finishedAt ?? null,
    errorCode: row.errorCode ?? null,
    errorMessage: row.errorMessage ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapEvent(row: JobEventRow): JobEventRecord {
  return {
    id: row.id,
    jobId: row.jobId,
    eventType: row.eventType,
    sequence: row.sequence,
    payloadJson: row.payloadJson,
    createdAt: row.createdAt,
  };
}

export class DrizzleJobRepository implements JobRepository {
  constructor(private readonly db: DrizzleExecutor) {}

  async listByProject(projectId: string, limit = 100): Promise<JobRecord[]> {
    const rows = await this.db
      .select()
      .from(jobs)
      .where(eq(jobs.projectId, projectId))
      .orderBy(desc(jobs.createdAt))
      .limit(limit);
    return rows.map(mapJob);
  }

  async findById(id: string): Promise<JobRecord | null> {
    const [row] = await this.db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
    return row ? mapJob(row) : null;
  }

  async insert(values: JobInsert): Promise<JobRecord> {
    const [row] = await this.db.insert(jobs).values(values).returning();
    if (!row) throw new Error('Failed to persist job');
    return mapJob(row);
  }

  async update(
    id: string,
    patch: Parameters<JobRepository['update']>[1],
  ): Promise<JobRecord | null> {
    const [row] = await this.db.update(jobs).set(patch).where(eq(jobs.id, id)).returning();
    return row ? mapJob(row) : null;
  }

  async requestCancellation(id: string, now: Date): Promise<JobRecord | null> {
    const [row] = await this.db
      .update(jobs)
      .set({
        status: 'CANCEL_REQUESTED',
        cancelRequestedAt: now,
        updatedAt: now,
      })
      .where(eq(jobs.id, id))
      .returning();
    return row ? mapJob(row) : null;
  }

  async listEvents(jobId: string, afterId: number, limit: number): Promise<JobEventRecord[]> {
    const rows = await this.db
      .select()
      .from(jobEvents)
      .where(and(eq(jobEvents.jobId, jobId), gt(jobEvents.id, afterId)))
      .orderBy(asc(jobEvents.id))
      .limit(limit);
    return rows.map(mapEvent);
  }

  async nextEventSequence(jobId: string): Promise<number> {
    const [agg] = await this.db
      .select({ maxSequence: max(jobEvents.sequence) })
      .from(jobEvents)
      .where(eq(jobEvents.jobId, jobId));
    return Number(agg?.maxSequence ?? 0) + 1;
  }

  async insertEvent(values: JobEventInsert): Promise<void> {
    await this.db.insert(jobEvents).values(values);
  }

  async insertMetric(values: {
    jobId: string;
    metricName: string;
    metricValue: number;
    step: number | null;
    epoch: number | null;
  }): Promise<void> {
    await this.db.insert(jobMetrics).values(values);
  }

  async expireStaleAgentLeases(agentId: string, now: Date, staleAfter: Date): Promise<void> {
    await this.db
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
          lt(jobs.heartbeatAt, staleAfter),
        ),
      );
  }

  async listClaimCandidates(agentId: string, now: Date, limit: number): Promise<JobRecord[]> {
    const rows = await this.db
      .select()
      .from(jobs)
      .where(
        and(
          eq(jobs.computeTargetId, agentId),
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
      .limit(limit);
    return rows.map(mapJob);
  }

  async claimCandidate(input: {
    jobId: string;
    currentStatus: string;
    workerId: string;
    now: Date;
    leaseExpiresAt: Date;
    startedAt: Date | null;
    nextAttempt: number;
    nextStatus: string;
  }): Promise<JobRecord | null> {
    const [claimed] = await this.db
      .update(jobs)
      .set({
        status: input.nextStatus,
        workerId: input.workerId,
        attempt: input.nextAttempt,
        heartbeatAt: input.now,
        leaseExpiresAt: input.leaseExpiresAt,
        startedAt: input.startedAt ?? input.now,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(jobs.id, input.jobId),
          eq(jobs.status, input.currentStatus),
          or(
            isNull(jobs.workerId),
            eq(jobs.workerId, input.workerId),
            isNull(jobs.leaseExpiresAt),
            lt(jobs.leaseExpiresAt, input.now),
          ),
        ),
      )
      .returning();
    return claimed ? mapJob(claimed) : null;
  }

  async listTerminalOlderThan(cutoff: Date, limit: number): Promise<string[]> {
    const terminal = await this.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(
        and(inArray(jobs.status, ['SUCCEEDED', 'FAILED', 'CANCELLED']), lt(jobs.finishedAt, cutoff)),
      )
      .limit(limit);
    return terminal.map((row) => row.id);
  }

  async deleteEventsForJobs(jobIds: string[]): Promise<number> {
    if (jobIds.length === 0) return 0;
    const deletedEvents = await this.db
      .delete(jobEvents)
      .where(inArray(jobEvents.jobId, jobIds))
      .returning({ id: jobEvents.id });
    return deletedEvents.length;
  }

  async deleteMetricsForJobs(jobIds: string[]): Promise<void> {
    if (jobIds.length === 0) return;
    await this.db.delete(jobMetrics).where(inArray(jobMetrics.jobId, jobIds));
  }
}
