import type { Job, JobEvent, JobStatus } from '@adapterlab/contracts';
import type { Clock } from '../../domain/ports/clock.js';
import type { JobRepository } from '../../domain/ports/job-repository.js';
import type { ProjectRepository } from '../../domain/ports/project-repository.js';
import type { UnitOfWork } from '../../domain/ports/unit-of-work.js';
import type { JobEventRecord, JobRecord } from '../../domain/jobs/job-record.js';
import { requireProject } from '../../domain/shared/project-guard.js';
import { toIso } from '../../domain/shared/time.js';

const TERMINAL: ReadonlySet<JobStatus> = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED']);

export function mapJob(row: JobRecord): Job {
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

export function mapJobEvent(row: JobEventRecord): JobEvent {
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

export class JobUseCases {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly jobs: JobRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: Clock,
  ) {}

  async listJobs(projectId: string): Promise<Job[]> {
    await requireProject(this.projects, projectId, (message) => new JobValidationError(message));
    const rows = await this.jobs.listByProject(projectId);
    return rows.map(mapJob);
  }

  async getJob(id: string): Promise<Job> {
    const row = await this.jobs.findById(id);
    if (!row) {
      throw new JobNotFoundError(id);
    }
    return mapJob(row);
  }

  async listJobEvents(jobId: string, afterId = 0, limit = 200): Promise<JobEvent[]> {
    await this.getJob(jobId);
    const rows = await this.jobs.listEvents(jobId, afterId, Math.max(1, Math.min(limit, 500)));
    return rows.map(mapJobEvent);
  }

  async requestJobCancellation(id: string): Promise<Job> {
    const row = await this.jobs.findById(id);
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

    const now = this.clock.now();
    const updated = await this.unitOfWork.transaction(async (ports) => {
      const next = await ports.jobs.requestCancellation(id, now);
      if (!next) {
        throw new JobNotFoundError(id);
      }

      await ports.jobs.insertEvent({
        jobId: id,
        eventType: 'STATE_CHANGED',
        sequence: await ports.jobs.nextEventSequence(id),
        payloadJson: {
          status: 'CANCEL_REQUESTED',
          message: 'Cancellation requested',
        },
      });

      await ports.outbox.insert({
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
}
