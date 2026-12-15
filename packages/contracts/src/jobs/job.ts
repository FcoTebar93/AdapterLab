import { Type, type Static } from '@sinclair/typebox';

export const JobKindSchema = Type.Union([
  Type.Literal('TRAINING'),
  Type.Literal('EVALUATION'),
  Type.Literal('DEPLOYMENT_START'),
  Type.Literal('DEPLOYMENT_STOP'),
  Type.Literal('EXPORT'),
]);

export const JobStatusSchema = Type.Union([
  Type.Literal('QUEUED'),
  Type.Literal('PREPARING'),
  Type.Literal('RUNNING'),
  Type.Literal('FINALIZING'),
  Type.Literal('CANCEL_REQUESTED'),
  Type.Literal('SUCCEEDED'),
  Type.Literal('FAILED'),
  Type.Literal('CANCELLED'),
]);

export const JobEventTypeSchema = Type.Union([
  Type.Literal('STATE_CHANGED'),
  Type.Literal('PROGRESS'),
  Type.Literal('LOG'),
  Type.Literal('WARNING'),
  Type.Literal('METRIC'),
  Type.Literal('HEARTBEAT'),
  Type.Literal('ARTIFACT_CREATED'),
]);

export const JobStreamMessageSchema = Type.Object(
  {
    jobId: Type.String({ minLength: 1 }),
    schemaVersion: Type.Integer({ minimum: 1 }),
    createdAt: Type.String({ minLength: 1 }),
    eventType: Type.Union([Type.Literal('JOB_SUBMITTED'), Type.Literal('JOB_CANCEL_REQUESTED')]),
  },
  { additionalProperties: false },
);

export const JobSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    kind: JobKindSchema,
    status: JobStatusSchema,
    payload: Type.Record(Type.String(), Type.Unknown()),
    schemaVersion: Type.Integer({ minimum: 1 }),
    attempt: Type.Integer({ minimum: 0 }),
    maxAttempts: Type.Integer({ minimum: 1 }),
    idempotencyKey: Type.String({ minLength: 1 }),
    computeTargetId: Type.Union([Type.String(), Type.Null()]),
    workerId: Type.Union([Type.String(), Type.Null()]),
    heartbeatAt: Type.Union([Type.String(), Type.Null()]),
    leaseExpiresAt: Type.Union([Type.String(), Type.Null()]),
    cancelRequestedAt: Type.Union([Type.String(), Type.Null()]),
    startedAt: Type.Union([Type.String(), Type.Null()]),
    finishedAt: Type.Union([Type.String(), Type.Null()]),
    errorCode: Type.Union([Type.String(), Type.Null()]),
    errorMessage: Type.Union([Type.String(), Type.Null()]),
    createdAt: Type.String({ minLength: 1 }),
    updatedAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const JobListResponseSchema = Type.Object(
  {
    items: Type.Array(JobSchema),
  },
  { additionalProperties: false },
);

export const JobEventSchema = Type.Object(
  {
    id: Type.Integer({ minimum: 1 }),
    jobId: Type.String({ minLength: 1 }),
    eventType: JobEventTypeSchema,
    sequence: Type.Integer({ minimum: 1 }),
    payload: Type.Record(Type.String(), Type.Unknown()),
    createdAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const JobEventListResponseSchema = Type.Object(
  {
    items: Type.Array(JobEventSchema),
  },
  { additionalProperties: false },
);

export const JobMetricSchema = Type.Object(
  {
    id: Type.Integer({ minimum: 1 }),
    jobId: Type.String({ minLength: 1 }),
    step: Type.Union([Type.Integer(), Type.Null()]),
    epoch: Type.Union([Type.Number(), Type.Null()]),
    metricName: Type.String({ minLength: 1 }),
    metricValue: Type.Number(),
    createdAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export type JobKind = Static<typeof JobKindSchema>;
export type JobStatus = Static<typeof JobStatusSchema>;
export type JobEventType = Static<typeof JobEventTypeSchema>;
export type JobStreamMessage = Static<typeof JobStreamMessageSchema>;
export type Job = Static<typeof JobSchema>;
export type JobListResponse = Static<typeof JobListResponseSchema>;
export type JobEvent = Static<typeof JobEventSchema>;
export type JobEventListResponse = Static<typeof JobEventListResponseSchema>;
export type JobMetric = Static<typeof JobMetricSchema>;
