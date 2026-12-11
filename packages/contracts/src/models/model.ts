import { Type, type Static } from '@sinclair/typebox';

export const ModelProviderSchema = Type.Union([
  Type.Literal('HUGGING_FACE'),
  Type.Literal('LOCAL'),
]);

export const ModelSupportStatusSchema = Type.Union([
  Type.Literal('SUPPORTED'),
  Type.Literal('EXPERIMENTAL'),
  Type.Literal('UNSUPPORTED'),
]);

export const ModelSearchHitSchema = Type.Object(
  {
    modelId: Type.String(),
    provider: ModelProviderSchema,
    pipelineTag: Type.Union([Type.String(), Type.Null()]),
    likes: Type.Union([Type.Integer(), Type.Null()]),
    downloads: Type.Union([Type.Integer(), Type.Null()]),
    gated: Type.Boolean(),
    supportStatus: ModelSupportStatusSchema,
    supportNotes: Type.Union([Type.String(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const ModelSearchResponseSchema = Type.Object(
  {
    query: Type.String(),
    items: Type.Array(ModelSearchHitSchema),
    note: Type.String(),
  },
  { additionalProperties: false },
);

export const ResolveModelRequestSchema = Type.Object(
  {
    modelId: Type.String({ minLength: 1, maxLength: 512 }),
    revision: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 128 }), Type.Null()])),
    provider: Type.Optional(ModelProviderSchema),
  },
  { additionalProperties: false },
);

export const BaseModelSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    provider: ModelProviderSchema,
    modelId: Type.String(),
    revision: Type.String(),
    requestedRevision: Type.Union([Type.String(), Type.Null()]),
    architecture: Type.Union([Type.String(), Type.Null()]),
    taskType: Type.String(),
    parameterCount: Type.Union([Type.Integer(), Type.Null()]),
    license: Type.Union([Type.String(), Type.Null()]),
    gated: Type.Boolean(),
    capabilities: Type.Record(Type.String(), Type.Unknown()),
    modelCard: Type.Record(Type.String(), Type.Unknown()),
    supportStatus: ModelSupportStatusSchema,
    supportNotes: Type.Union([Type.String(), Type.Null()]),
    createdAt: Type.String({ minLength: 1 }),
    lastResolvedAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const ResolveModelResponseSchema = Type.Object(
  {
    model: BaseModelSchema,
    downloadedWeights: Type.Literal(false),
  },
  { additionalProperties: false },
);

export const BaseModelListResponseSchema = Type.Object(
  {
    items: Type.Array(BaseModelSchema),
  },
  { additionalProperties: false },
);

export type ModelProvider = Static<typeof ModelProviderSchema>;
export type ModelSupportStatus = Static<typeof ModelSupportStatusSchema>;
export type ModelSearchHit = Static<typeof ModelSearchHitSchema>;
export type ModelSearchResponse = Static<typeof ModelSearchResponseSchema>;
export type ResolveModelRequest = Static<typeof ResolveModelRequestSchema>;
export type BaseModel = Static<typeof BaseModelSchema>;
export type ResolveModelResponse = Static<typeof ResolveModelResponseSchema>;
export type BaseModelListResponse = Static<typeof BaseModelListResponseSchema>;
