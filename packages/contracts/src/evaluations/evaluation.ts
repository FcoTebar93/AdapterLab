import { Type, type Static } from '@sinclair/typebox';

export const EvaluationRunStatusSchema = Type.Union([
  Type.Literal('QUEUED'),
  Type.Literal('PREPARING'),
  Type.Literal('RUNNING'),
  Type.Literal('FINALIZING'),
  Type.Literal('CANCEL_REQUESTED'),
  Type.Literal('SUCCEEDED'),
  Type.Literal('FAILED'),
  Type.Literal('CANCELLED'),
]);

export const EvaluationRunConfigSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    seed: Type.Integer({ minimum: 0 }),
    maxSamples: Type.Integer({ minimum: 1, maximum: 500 }),
    maxNewTokens: Type.Integer({ minimum: 1, maximum: 2048 }),
    temperature: Type.Number({ minimum: 0, maximum: 2 }),
    topP: Type.Number({ minimum: 0, maximum: 1 }),
    doSample: Type.Boolean(),
    compatibilityMode: Type.Boolean(),
    computeLoss: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const EvaluationSummarySchema = Type.Object(
  {
    sampleCount: Type.Integer({ minimum: 0 }),
    baseTokenCount: Type.Integer({ minimum: 0 }),
    adapterTokenCount: Type.Integer({ minimum: 0 }),
    baseLatencyMsTotal: Type.Number({ minimum: 0 }),
    adapterLatencyMsTotal: Type.Number({ minimum: 0 }),
    baseLatencyMsAvg: Type.Number({ minimum: 0 }),
    adapterLatencyMsAvg: Type.Number({ minimum: 0 }),
    baseLossAvg: Type.Union([Type.Number(), Type.Null()]),
    adapterLossAvg: Type.Union([Type.Number(), Type.Null()]),
    basePerplexityAvg: Type.Union([Type.Number(), Type.Null()]),
    adapterPerplexityAvg: Type.Union([Type.Number(), Type.Null()]),
    notes: Type.Array(Type.String()),
  },
  { additionalProperties: false },
);

export const EvaluationReportRowSchema = Type.Object(
  {
    index: Type.Integer({ minimum: 0 }),
    prompt: Type.String(),
    reference: Type.Union([Type.String(), Type.Null()]),
    baseOutput: Type.String(),
    adapterOutput: Type.String(),
    baseTokenCount: Type.Integer({ minimum: 0 }),
    adapterTokenCount: Type.Integer({ minimum: 0 }),
    baseLatencyMs: Type.Number({ minimum: 0 }),
    adapterLatencyMs: Type.Number({ minimum: 0 }),
    baseLoss: Type.Union([Type.Number(), Type.Null()]),
    adapterLoss: Type.Union([Type.Number(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const EvaluationJobSpecSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    kind: Type.Literal('EVALUATION'),
    jobId: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    evaluationRunId: Type.String({ minLength: 1 }),
    baseModel: Type.Object(
      {
        id: Type.String({ minLength: 1 }),
        provider: Type.Literal('HUGGING_FACE'),
        modelId: Type.String({ minLength: 1 }),
        revision: Type.String({ minLength: 1 }),
        trustRemoteCode: Type.Literal(false),
      },
      { additionalProperties: false },
    ),
    adapter: Type.Object(
      {
        adapterId: Type.String({ minLength: 1 }),
        adapterVersionId: Type.String({ minLength: 1 }),
        versionNumber: Type.Integer({ minimum: 1 }),
        rootStorageKey: Type.String({ minLength: 1 }),
        expectedBaseModelId: Type.String({ minLength: 1 }),
        expectedBaseRevision: Type.String({ minLength: 1 }),
        files: Type.Optional(
          Type.Array(
            Type.Object(
              {
                relativePath: Type.String({ minLength: 1 }),
                checksumSha256: Type.String({ minLength: 64, maxLength: 64 }),
                sizeBytes: Type.Integer({ minimum: 0 }),
              },
              { additionalProperties: false },
            ),
          ),
        ),
      },
      { additionalProperties: false },
    ),
    dataset: Type.Object(
      {
        datasetId: Type.String({ minLength: 1 }),
        datasetVersionId: Type.String({ minLength: 1 }),
        schemaType: Type.Union([
          Type.Literal('CONVERSATIONAL'),
          Type.Literal('PROMPT_COMPLETION'),
        ]),
        contentFingerprint: Type.String({ minLength: 1 }),
        evalStorageKey: Type.String({ minLength: 1 }),
        rowCount: Type.Integer({ minimum: 1 }),
      },
      { additionalProperties: false },
    ),
    config: EvaluationRunConfigSchema,
    output: Type.Object(
      {
        reportKey: Type.String({ minLength: 1 }),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export const EvaluationRunSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    name: Type.String({ minLength: 1, maxLength: 160 }),
    status: EvaluationRunStatusSchema,
    adapterVersionId: Type.String({ minLength: 1 }),
    datasetVersionId: Type.String({ minLength: 1 }),
    baseModelId: Type.String({ minLength: 1 }),
    config: EvaluationRunConfigSchema,
    summary: Type.Union([EvaluationSummarySchema, Type.Null()]),
    reportArtifactId: Type.Union([Type.String(), Type.Null()]),
    jobId: Type.Union([Type.String(), Type.Null()]),
    startedAt: Type.Union([Type.String(), Type.Null()]),
    finishedAt: Type.Union([Type.String(), Type.Null()]),
    failureCode: Type.Union([Type.String(), Type.Null()]),
    failureMessage: Type.Union([Type.String(), Type.Null()]),
    createdAt: Type.String({ minLength: 1 }),
    updatedAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const EvaluationRunListResponseSchema = Type.Object(
  {
    items: Type.Array(EvaluationRunSchema),
  },
  { additionalProperties: false },
);

export const EvaluationReportResponseSchema = Type.Object(
  {
    evaluationRunId: Type.String({ minLength: 1 }),
    summary: Type.Union([EvaluationSummarySchema, Type.Null()]),
    items: Type.Array(EvaluationReportRowSchema),
    notes: Type.Array(Type.String()),
  },
  { additionalProperties: false },
);

export const CreateEvaluationRunRequestSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 160 }),
    adapterVersionId: Type.String({ minLength: 1 }),
    datasetVersionId: Type.String({ minLength: 1 }),
    seed: Type.Optional(Type.Integer({ minimum: 0 })),
    maxSamples: Type.Optional(Type.Integer({ minimum: 1, maximum: 500 })),
    maxNewTokens: Type.Optional(Type.Integer({ minimum: 1, maximum: 2048 })),
    temperature: Type.Optional(Type.Number({ minimum: 0, maximum: 2 })),
    topP: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
    doSample: Type.Optional(Type.Boolean()),
    compatibilityMode: Type.Optional(Type.Boolean()),
    computeLoss: Type.Optional(Type.Boolean()),
    computeTargetId: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  },
  { additionalProperties: false },
);

export type EvaluationRunStatus = Static<typeof EvaluationRunStatusSchema>;
export type EvaluationRunConfig = Static<typeof EvaluationRunConfigSchema>;
export type EvaluationSummary = Static<typeof EvaluationSummarySchema>;
export type EvaluationReportRow = Static<typeof EvaluationReportRowSchema>;
export type EvaluationJobSpec = Static<typeof EvaluationJobSpecSchema>;
export type EvaluationRun = Static<typeof EvaluationRunSchema>;
export type EvaluationRunListResponse = Static<typeof EvaluationRunListResponseSchema>;
export type EvaluationReportResponse = Static<typeof EvaluationReportResponseSchema>;
export type CreateEvaluationRunRequest = Static<typeof CreateEvaluationRunRequestSchema>;
