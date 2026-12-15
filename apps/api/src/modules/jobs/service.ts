import type { Job, JobEvent, JobStatus } from '@adapterlab/contracts';
import { and, asc, desc, eq, gt, max } from 'drizzle-orm';
import type { AppDatabase } from '../../db/client.js';
import {
  jobEvents,
  jobs,
  projects,
  outboxEvents,
  type JobEventRow,
  type JobRow,
} from '../../db/schema/index.js';

const TERMINAL: ReadonlySet<JobStatus> = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED']);

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function mapJob(row: JobRow): Job {
  return {
    id: row.id,
    projectId: row.projectId,
    kind: row.kind as Job['kind'],
    status: row.status as JobStatus,
    payload: row.payloadJson,
    schemaVersion: row.schemaVersion,
    attempt: row.attempt,
    maxAttempts: row.maxAttempts,
    idempotencyKey: row.idempotencyKey,
    computeTargetId: row.computeTargetId ?? null,
    workerId: row.workerId ?? null,
    heartbeatAt: toIso(row.heartbeatAt),
    leaseExpiresAt: toIso(row.leaseExpiresAt),
    cancelRequestedAt: toIso(row.cancelRequestedAt),
    startedAt: toIso(row.startedAt),
    finishedAt: toIso(row.finishedAt),
    errorCode: row.errorCode ?? null,
    errorMessage: row.errorMessage ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapJobEvent(row: JobEventRow): JobEvent {
  return {
    id: row.id,
    jobId: row.jobId,
    eventType: row.eventType as JobEvent['eventType'],
    sequence: row.sequence,
    payload: row.payloadJson,
    createdAt: row.createdAt.toISOString(),
  };
}

export class JobConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JobConflictError';
  }
}

export class JobNotFoundError extends Error {
  constructor(id: string) {
    super(`Job not found: ${id}`);
    this.name = 'JobNotFoundError';
  }
}

export class JobValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JobValidationError';
  }
}

async function requireProject(db: AppDatabase, projectId: string): Promise<void> {
  const [row] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!row) {
    throw new JobValidationError(`Project not found: ${projectId}`);
  }
}

export async function listJobs(db: AppDatabase, projectId: string): Promise<Job[]> {
  await requireProject(db, projectId);
  const rows = await db
    .select()
    .from(jobs)
    .where(eq(jobs.projectId, projectId))
    .orderBy(desc(jobs.createdAt))
    .limit(100);
  return rows.map(mapJob);
}

export async function getJob(db: AppDatabase, id: string): Promise<Job> {
  const [row] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  if (!row) {
    throw new JobNotFoundError(id);
  }
  return mapJob(row);
}

export async function listJobEvents(
  db: AppDatabase,
  jobId: string,
  afterId = 0,
  limit = 200,
): Promise<JobEvent[]> {
  await getJob(db, jobId);
  const rows = await db
    .select()
    .from(jobEvents)
    .where(and(eq(jobEvents.jobId, jobId), gt(jobEvents.id, afterId)))
    .orderBy(asc(jobEvents.id))
    .limit(Math.max(1, Math.min(limit, 500)));
  return rows.map(mapJobEvent);
}

export async function requestJobCancellation(db: AppDatabase, id: string): Promise<Job> {
  const [row] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  if (!row) {
    throw new JobNotFoundError(id);
  }

  const status = row.status as JobStatus;
  if (TERMINAL.has(status)) {
    throw new JobValidationError(`Job is already terminal (${status})`);
  }
  if (status === 'CANCEL_REQUESTED' || row.cancelRequestedAt) {
    return mapJob(row);
  }

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [next] = await tx
      .update(jobs)
      .set({
        status: 'CANCEL_REQUESTED',
        cancelRequestedAt: now,
        updatedAt: now,
      })
      .where(eq(jobs.id, id))
      .returning();
    if (!next) {
      throw new JobNotFoundError(id);
    }

    const [agg] = await tx
      .select({ maxSequence: max(jobEvents.sequence) })
      .from(jobEvents)
      .where(eq(jobEvents.jobId, id));
    await tx.insert(jobEvents).values({
      jobId: id,
      eventType: 'STATE_CHANGED',
      sequence: Number(agg?.maxSequence ?? 0) + 1,
      payloadJson: {
        status: 'CANCEL_REQUESTED',
        message: 'Cancellation requested',
      },
    });

    await tx.insert(outboxEvents).values({
      aggregateType: 'JOB',
      aggregateId: id,
      eventType: 'JOB_CANCEL_REQUESTED',
      payloadJson: {
        jobId: id,
        schemaVersion: next.schemaVersion,
        createdAt: now.toISOString(),
        eventType: 'JOB_CANCEL_REQUESTED',
      },
    });

    return next;
  });

  return mapJob(updated);
}
