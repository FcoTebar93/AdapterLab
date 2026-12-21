export type JobPayload = {
  schemaVersion: number;
  kind: string;
  [key: string]: unknown;
};

export type JobRecord = {
  id: string;
  projectId: string;
  kind: string;
  status: string;
  payloadJson: JobPayload;
  schemaVersion: number;
  attempt: number;
  maxAttempts: number;
  idempotencyKey: string;
  computeTargetId: string | null;
  deploymentId: string | null;
  workerId: string | null;
  heartbeatAt: Date | null;
  leaseExpiresAt: Date | null;
  cancelRequestedAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type JobEventRecord = {
  id: number;
  jobId: string;
  eventType: string;
  sequence: number;
  payloadJson: Record<string, unknown>;
  createdAt: Date;
};
