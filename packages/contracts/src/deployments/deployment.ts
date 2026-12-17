import { Type, type Static } from '@sinclair/typebox';

export const DeploymentStatusSchema = Type.Union([
  Type.Literal('QUEUED'),
  Type.Literal('STARTING'),
  Type.Literal('RUNNING'),
  Type.Literal('UNHEALTHY'),
  Type.Literal('STOPPING'),
  Type.Literal('STOPPED'),
  Type.Literal('FAILED'),
]);

export const DeploymentRuntimeSchema = Type.Literal('TRANSFORMERS_PEFT');

export const DeploymentConfigSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    runtime: DeploymentRuntimeSchema,
    host: Type.Literal('127.0.0.1'),
    maxNewTokens: Type.Integer({ minimum: 1, maximum: 4096 }),
    temperature: Type.Number({ minimum: 0, maximum: 2 }),
    topP: Type.Number({ minimum: 0, maximum: 1 }),
    dtype: Type.Union([
      Type.Literal('auto'),
      Type.Literal('float16'),
      Type.Literal('bfloat16'),
      Type.Literal('float32'),
    ]),
    trustRemoteCode: Type.Literal(false),
  },
  { additionalProperties: false },
);

export const DeploymentHealthSchema = Type.Object(
  {
    ok: Type.Boolean(),
    checkedAt: Type.String({ minLength: 1 }),
    statusCode: Type.Union([Type.Integer(), Type.Null()]),
    latencyMs: Type.Union([Type.Number(), Type.Null()]),
    detail: Type.Union([Type.String(), Type.Null()]),
    modelLoaded: Type.Union([Type.Boolean(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const DeploymentSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    adapterVersionId: Type.String({ minLength: 1 }),
    runtime: DeploymentRuntimeSchema,
    status: DeploymentStatusSchema,
    host: Type.String({ minLength: 1 }),
    port: Type.Union([Type.Integer({ minimum: 1, maximum: 65535 }), Type.Null()]),
    processId: Type.Union([Type.Integer(), Type.Null()]),
    endpointUrl: Type.Union([Type.String(), Type.Null()]),
    config: DeploymentConfigSchema,
    health: Type.Union([DeploymentHealthSchema, Type.Null()]),
    startJobId: Type.Union([Type.String(), Type.Null()]),
    stopJobId: Type.Union([Type.String(), Type.Null()]),
    startedAt: Type.Union([Type.String(), Type.Null()]),
    stoppedAt: Type.Union([Type.String(), Type.Null()]),
    failureCode: Type.Union([Type.String(), Type.Null()]),
    failureMessage: Type.Union([Type.String(), Type.Null()]),
    createdAt: Type.String({ minLength: 1 }),
    updatedAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const DeploymentListResponseSchema = Type.Object(
  {
    items: Type.Array(DeploymentSchema),
  },
  { additionalProperties: false },
);

export const CreateDeploymentRequestSchema = Type.Object(
  {
    adapterVersionId: Type.String({ minLength: 1 }),
    maxNewTokens: Type.Optional(Type.Integer({ minimum: 1, maximum: 4096 })),
    temperature: Type.Optional(Type.Number({ minimum: 0, maximum: 2 })),
    topP: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
    dtype: Type.Optional(
      Type.Union([
        Type.Literal('auto'),
        Type.Literal('float16'),
        Type.Literal('bfloat16'),
        Type.Literal('float32'),
      ]),
    ),
  },
  { additionalProperties: false },
);

export const DeploymentChatMessageSchema = Type.Object(
  {
    role: Type.Union([Type.Literal('system'), Type.Literal('user'), Type.Literal('assistant')]),
    content: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const DeploymentChatRequestSchema = Type.Object(
  {
    messages: Type.Array(DeploymentChatMessageSchema, { minItems: 1 }),
    maxTokens: Type.Optional(Type.Integer({ minimum: 1, maximum: 4096 })),
    temperature: Type.Optional(Type.Number({ minimum: 0, maximum: 2 })),
    topP: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
  },
  { additionalProperties: false },
);

export const DeploymentChatResponseSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    object: Type.Literal('chat.completion'),
    created: Type.Integer(),
    model: Type.String({ minLength: 1 }),
    choices: Type.Array(
      Type.Object(
        {
          index: Type.Integer({ minimum: 0 }),
          message: DeploymentChatMessageSchema,
          finishReason: Type.Union([Type.String(), Type.Null()]),
        },
        { additionalProperties: false },
      ),
    ),
    usage: Type.Object(
      {
        promptTokens: Type.Integer({ minimum: 0 }),
        completionTokens: Type.Integer({ minimum: 0 }),
        totalTokens: Type.Integer({ minimum: 0 }),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export const DeploymentStartJobSpecSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    kind: Type.Literal('DEPLOYMENT_START'),
    jobId: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    deploymentId: Type.String({ minLength: 1 }),
    adapterVersionId: Type.String({ minLength: 1 }),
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
        rootStorageKey: Type.String({ minLength: 1 }),
      },
      { additionalProperties: false },
    ),
    endpoint: Type.Object(
      {
        host: Type.Literal('127.0.0.1'),
        port: Type.Integer({ minimum: 1, maximum: 65535 }),
      },
      { additionalProperties: false },
    ),
    config: DeploymentConfigSchema,
  },
  { additionalProperties: false },
);

export type DeploymentStatus = Static<typeof DeploymentStatusSchema>;
export type DeploymentRuntime = Static<typeof DeploymentRuntimeSchema>;
export type DeploymentConfig = Static<typeof DeploymentConfigSchema>;
export type DeploymentHealth = Static<typeof DeploymentHealthSchema>;
export type Deployment = Static<typeof DeploymentSchema>;
export type DeploymentListResponse = Static<typeof DeploymentListResponseSchema>;
export type CreateDeploymentRequest = Static<typeof CreateDeploymentRequestSchema>;
export type DeploymentChatMessage = Static<typeof DeploymentChatMessageSchema>;
export type DeploymentChatRequest = Static<typeof DeploymentChatRequestSchema>;
export type DeploymentChatResponse = Static<typeof DeploymentChatResponseSchema>;
export type DeploymentStartJobSpec = Static<typeof DeploymentStartJobSpecSchema>;
