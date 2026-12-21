import { Type, type Static } from '@sinclair/typebox';
import { HardwareCapabilitiesSchema } from '../system/capabilities.js';

export const ComputeProviderTypeSchema = Type.Union([
  Type.Literal('LOCAL'),
  Type.Literal('REMOTE_AGENT'),
]);

export const ComputeTargetStatusSchema = Type.Union([
  Type.Literal('AVAILABLE'),
  Type.Literal('BUSY'),
  Type.Literal('OFFLINE'),
  Type.Literal('DISABLED'),
  Type.Literal('REVOKED'),
]);

export const ComputeTargetSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    projectId: Type.Union([Type.String(), Type.Null()]),
    name: Type.String({ minLength: 1, maxLength: 120 }),
    providerType: ComputeProviderTypeSchema,
    status: ComputeTargetStatusSchema,
    capabilities: Type.Record(Type.String(), Type.Unknown()),
    tokenPrefix: Type.Union([Type.String(), Type.Null()]),
    lastHeartbeatAt: Type.Union([Type.String(), Type.Null()]),
    revokedAt: Type.Union([Type.String(), Type.Null()]),
    createdAt: Type.String({ minLength: 1 }),
    updatedAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const ComputeTargetListResponseSchema = Type.Object(
  {
    items: Type.Array(ComputeTargetSchema),
  },
  { additionalProperties: false },
);

export const RegisterRemoteAgentRequestSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 120 }),
    projectId: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  },
  { additionalProperties: false },
);

export const RegisterRemoteAgentResponseSchema = Type.Object(
  {
    computeTarget: ComputeTargetSchema,
    /** Shown once. Store securely on the remote host; AdapterLab only keeps a hash. */
    agentToken: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const AgentHeartbeatRequestSchema = Type.Object(
  {
    capabilities: HardwareCapabilitiesSchema,
    status: Type.Optional(
      Type.Union([
        Type.Literal('AVAILABLE'),
        Type.Literal('BUSY'),
        Type.Literal('OFFLINE'),
      ]),
    ),
    currentJobId: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  },
  { additionalProperties: false },
);

export const AgentHeartbeatResponseSchema = Type.Object(
  {
    computeTarget: ComputeTargetSchema,
    serverTime: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const AgentJobSummarySchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    kind: Type.String({ minLength: 1 }),
    status: Type.String({ minLength: 1 }),
    schemaVersion: Type.Integer({ minimum: 1 }),
    payload: Type.Record(Type.String(), Type.Unknown()),
    attempt: Type.Integer({ minimum: 0 }),
    maxAttempts: Type.Integer({ minimum: 1 }),
    leaseExpiresAt: Type.Union([Type.String(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const AgentClaimJobResponseSchema = Type.Object(
  {
    job: Type.Union([AgentJobSummarySchema, Type.Null()]),
  },
  { additionalProperties: false },
);

export const AgentJobStatusUpdateSchema = Type.Object(
  {
    status: Type.Union([
      Type.Literal('PREPARING'),
      Type.Literal('RUNNING'),
      Type.Literal('FINALIZING'),
      Type.Literal('SUCCEEDED'),
      Type.Literal('FAILED'),
      Type.Literal('CANCELLED'),
    ]),
    errorCode: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    errorMessage: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  },
  { additionalProperties: false },
);

export const AgentJobEventRequestSchema = Type.Object(
  {
    eventType: Type.Union([
      Type.Literal('STATE_CHANGED'),
      Type.Literal('PROGRESS'),
      Type.Literal('LOG'),
      Type.Literal('WARNING'),
      Type.Literal('METRIC'),
      Type.Literal('HEARTBEAT'),
      Type.Literal('ARTIFACT_CREATED'),
    ]),
    payload: Type.Record(Type.String(), Type.Unknown()),
  },
  { additionalProperties: false },
);

export const AgentMetricRequestSchema = Type.Object(
  {
    metricName: Type.String({ minLength: 1 }),
    metricValue: Type.Number(),
    step: Type.Optional(Type.Union([Type.Integer(), Type.Null()])),
    epoch: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
  },
  { additionalProperties: false },
);

export const ArtifactTransferDirectionSchema = Type.Union([
  Type.Literal('DOWNLOAD'),
  Type.Literal('UPLOAD'),
]);

export const CreateArtifactGrantRequestSchema = Type.Object(
  {
    jobId: Type.String({ minLength: 1 }),
    storageKey: Type.String({ minLength: 1 }),
    direction: ArtifactTransferDirectionSchema,
    ttlSeconds: Type.Optional(Type.Integer({ minimum: 30, maximum: 86_400 })),
    expectedChecksumSha256: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    maxBytes: Type.Optional(Type.Integer({ minimum: 1 })),
  },
  { additionalProperties: false },
);

export const ArtifactGrantSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    jobId: Type.String({ minLength: 1 }),
    storageKey: Type.String({ minLength: 1 }),
    direction: ArtifactTransferDirectionSchema,
    expiresAt: Type.String({ minLength: 1 }),
    transferUrl: Type.String({ minLength: 1 }),
    transferToken: Type.String({ minLength: 1 }),
    expectedChecksumSha256: Type.Union([Type.String(), Type.Null()]),
    maxBytes: Type.Union([Type.Integer(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const AgentTrainingRunUpdateSchema = Type.Object(
  {
    status: Type.String({ minLength: 1 }),
    environment: Type.Optional(Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()])),
    failureCode: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    failureMessage: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    started: Type.Optional(Type.Boolean()),
    finished: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const AgentRegisterAdapterRequestSchema = Type.Object(
  {
    jobId: Type.String({ minLength: 1 }),
    trainingRunId: Type.String({ minLength: 1 }),
    adapterName: Type.String({ minLength: 1, maxLength: 160 }),
    baseModelId: Type.String({ minLength: 1 }),
    peftConfig: Type.Record(Type.String(), Type.Unknown()),
    trainingManifest: Type.Record(Type.String(), Type.Unknown()),
    artifactFiles: Type.Array(
      Type.Object(
        {
          relativePath: Type.String({ minLength: 1 }),
          checksumSha256: Type.String({ minLength: 1 }),
          sizeBytes: Type.Integer({ minimum: 0 }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1 },
    ),
    totalBytes: Type.Integer({ minimum: 0 }),
    stagingRootKey: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const AgentEvaluationRunUpdateSchema = Type.Object(
  {
    status: Type.String({ minLength: 1 }),
    summary: Type.Optional(Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()])),
    failureCode: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    failureMessage: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    started: Type.Optional(Type.Boolean()),
    finished: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const AgentRegisterEvaluationReportRequestSchema = Type.Object(
  {
    jobId: Type.String({ minLength: 1 }),
    evaluationRunId: Type.String({ minLength: 1 }),
    reportKey: Type.String({ minLength: 1 }),
    checksumSha256: Type.String({ minLength: 64, maxLength: 64 }),
    sizeBytes: Type.Integer({ minimum: 0 }),
    summary: Type.Record(Type.String(), Type.Unknown()),
  },
  { additionalProperties: false },
);

export const AgentRegisterEvaluationReportResponseSchema = Type.Object(
  {
    artifactId: Type.String({ minLength: 1 }),
    evaluationRunId: Type.String({ minLength: 1 }),
    reportKey: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const AgentRegisterAdapterResponseSchema = Type.Object(
  {
    adapterId: Type.String({ minLength: 1 }),
    adapterVersionId: Type.String({ minLength: 1 }),
    versionNumber: Type.Integer({ minimum: 1 }),
    totalBytes: Type.Integer({ minimum: 0 }),
    rootStorageKey: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export type ComputeProviderType = Static<typeof ComputeProviderTypeSchema>;
export type ComputeTargetStatus = Static<typeof ComputeTargetStatusSchema>;
export type ComputeTarget = Static<typeof ComputeTargetSchema>;
export type ComputeTargetListResponse = Static<typeof ComputeTargetListResponseSchema>;
export type RegisterRemoteAgentRequest = Static<typeof RegisterRemoteAgentRequestSchema>;
export type RegisterRemoteAgentResponse = Static<typeof RegisterRemoteAgentResponseSchema>;
export type AgentHeartbeatRequest = Static<typeof AgentHeartbeatRequestSchema>;
export type AgentHeartbeatResponse = Static<typeof AgentHeartbeatResponseSchema>;
export type AgentJobSummary = Static<typeof AgentJobSummarySchema>;
export type AgentClaimJobResponse = Static<typeof AgentClaimJobResponseSchema>;
export type AgentJobStatusUpdate = Static<typeof AgentJobStatusUpdateSchema>;
export type AgentJobEventRequest = Static<typeof AgentJobEventRequestSchema>;
export type AgentMetricRequest = Static<typeof AgentMetricRequestSchema>;
export type ArtifactTransferDirection = Static<typeof ArtifactTransferDirectionSchema>;
export type CreateArtifactGrantRequest = Static<typeof CreateArtifactGrantRequestSchema>;
export type ArtifactGrant = Static<typeof ArtifactGrantSchema>;
export type AgentTrainingRunUpdate = Static<typeof AgentTrainingRunUpdateSchema>;
export type AgentRegisterAdapterRequest = Static<typeof AgentRegisterAdapterRequestSchema>;
export type AgentRegisterAdapterResponse = Static<typeof AgentRegisterAdapterResponseSchema>;
export type AgentEvaluationRunUpdate = Static<typeof AgentEvaluationRunUpdateSchema>;
export type AgentRegisterEvaluationReportRequest = Static<
  typeof AgentRegisterEvaluationReportRequestSchema
>;
export type AgentRegisterEvaluationReportResponse = Static<
  typeof AgentRegisterEvaluationReportResponseSchema
>;
