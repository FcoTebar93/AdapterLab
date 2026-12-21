import type { JobEventRecord, JobPayload, JobRecord } from '../jobs/job-record.js';

export type JobInsert = {
  id: string;
  projectId: string;
  kind: string;
  status: string;
  payloadJson: JobPayload;
  schemaVersion: number;
  attempt: number;
  maxAttempts: number;
  idempotencyKey: string;
  computeTargetId?: string | null;
  deploymentId?: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type JobEventInsert = {
  jobId: string;
  eventType: string;
  sequence: number;
  payloadJson: Record<string, unknown>;
};

export interface JobRepository {
  listByProject(projectId: string, limit?: number): Promise<JobRecord[]>;
  findById(id: string): Promise<JobRecord | null>;
  insert(values: JobInsert): Promise<JobRecord>;
  update(
    id: string,
    patch: Partial<
      Pick<
        JobRecord,
        | 'status'
        | 'workerId'
        | 'attempt'
        | 'heartbeatAt'
        | 'leaseExpiresAt'
        | 'cancelRequestedAt'
        | 'startedAt'
        | 'finishedAt'
        | 'errorCode'
        | 'errorMessage'
        | 'updatedAt'
      >
    >,
  ): Promise<JobRecord | null>;
  requestCancellation(id: string, now: Date): Promise<JobRecord | null>;
  listEvents(jobId: string, afterId: number, limit: number): Promise<JobEventRecord[]>;
  nextEventSequence(jobId: string): Promise<number>;
  insertEvent(values: JobEventInsert): Promise<void>;
  insertMetric(values: {
    jobId: string;
    metricName: string;
    metricValue: number;
    step: number | null;
    epoch: number | null;
  }): Promise<void>;
  expireStaleAgentLeases(agentId: string, now: Date, staleAfter: Date): Promise<void>;
  listClaimCandidates(agentId: string, now: Date, limit: number): Promise<JobRecord[]>;
  claimCandidate(input: {
    jobId: string;
    currentStatus: string;
    workerId: string;
    now: Date;
    leaseExpiresAt: Date;
    startedAt: Date | null;
    nextAttempt: number;
    nextStatus: string;
  }): Promise<JobRecord | null>;
  listTerminalOlderThan(cutoff: Date, limit: number): Promise<string[]>;
  deleteEventsForJobs(jobIds: string[]): Promise<number>;
  deleteMetricsForJobs(jobIds: string[]): Promise<void>;
}
