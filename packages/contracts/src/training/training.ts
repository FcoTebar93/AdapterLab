import { Type, type Static } from '@sinclair/typebox';

export const TrainingPresetSchema = Type.Union([
  Type.Literal('QUICK'),
  Type.Literal('BALANCED'),
  Type.Literal('CUSTOM'),
]);

export const TrainingMethodSchema = Type.Literal('SFT');
export const AdapterMethodSchema = Type.Literal('LORA');
export const QuantizationModeSchema = Type.Union([
  Type.Literal('NONE'),
  Type.Literal('4BIT_NF4'),
]);

export const LoraAdapterConfigSchema = Type.Object(
  {
    method: Type.Literal('LORA'),
    rank: Type.Integer({ minimum: 1, maximum: 256 }),
    alpha: Type.Integer({ minimum: 1, maximum: 1024 }),
    dropout: Type.Number({ minimum: 0, maximum: 1 }),
    targetModules: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
    bias: Type.Union([Type.Literal('none'), Type.Literal('all'), Type.Literal('lora_only')]),
    modulesToSave: Type.Array(Type.String({ minLength: 1 })),
  },
  { additionalProperties: false },
);

export const QuantizationConfigSchema = Type.Object(
  {
    mode: QuantizationModeSchema,
    computeDtype: Type.Union([Type.String(), Type.Null()]),
    doubleQuant: Type.Union([Type.Boolean(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const OptimizationConfigSchema = Type.Object(
  {
    learningRate: Type.Number({ exclusiveMinimum: 0 }),
    epochs: Type.Number({ exclusiveMinimum: 0 }),
    perDeviceTrainBatchSize: Type.Integer({ minimum: 1, maximum: 64 }),
    gradientAccumulationSteps: Type.Integer({ minimum: 1, maximum: 256 }),
    maxSeqLength: Type.Integer({ minimum: 32, maximum: 8192 }),
    warmupRatio: Type.Number({ minimum: 0, maximum: 1 }),
    weightDecay: Type.Number({ minimum: 0 }),
    lrSchedulerType: Type.String({ minLength: 1 }),
    gradientCheckpointing: Type.Boolean(),
    loggingSteps: Type.Integer({ minimum: 1 }),
    evalSteps: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
    saveSteps: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
    maxSteps: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  },
  { additionalProperties: false },
);

export const TrainingRunConfigSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    trainingMethod: TrainingMethodSchema,
    adapterMethod: AdapterMethodSchema,
    quantizationMode: QuantizationModeSchema,
    preset: TrainingPresetSchema,
    seed: Type.Integer({ minimum: 0 }),
    adapterName: Type.String({ minLength: 1, maxLength: 160 }),
    adapter: LoraAdapterConfigSchema,
    quantization: QuantizationConfigSchema,
    optimization: OptimizationConfigSchema,
  },
  { additionalProperties: false },
);

export const TrainingJobSpecSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    kind: Type.Literal('TRAINING'),
    jobId: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    trainingRunId: Type.String({ minLength: 1 }),
    baseModel: Type.Object(
      {
        id: Type.String({ minLength: 1 }),
        provider: Type.Literal('HUGGING_FACE'),
        modelId: Type.String({ minLength: 1 }),
        revision: Type.String({ minLength: 1 }),
        tokenizerId: Type.Union([Type.String(), Type.Null()]),
        tokenizerRevision: Type.Union([Type.String(), Type.Null()]),
        trustRemoteCode: Type.Literal(false),
        architecture: Type.Union([Type.String(), Type.Null()]),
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
        trainStorageKey: Type.String({ minLength: 1 }),
        validationStorageKey: Type.Union([Type.String(), Type.Null()]),
        trainRowCount: Type.Integer({ minimum: 1 }),
        validationRowCount: Type.Integer({ minimum: 0 }),
      },
      { additionalProperties: false },
    ),
    config: TrainingRunConfigSchema,
    output: Type.Object(
      {
        adapterRootKey: Type.String({ minLength: 1 }),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export const TrainingRunStatusSchema = Type.Union([
  Type.Literal('QUEUED'),
  Type.Literal('PREPARING'),
  Type.Literal('RUNNING'),
  Type.Literal('FINALIZING'),
  Type.Literal('CANCEL_REQUESTED'),
  Type.Literal('SUCCEEDED'),
  Type.Literal('FAILED'),
  Type.Literal('CANCELLED'),
]);

export const TrainingRunSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    name: Type.String({ minLength: 1, maxLength: 160 }),
    status: TrainingRunStatusSchema,
    baseModelId: Type.String({ minLength: 1 }),
    datasetVersionId: Type.String({ minLength: 1 }),
    trainingMethod: TrainingMethodSchema,
    adapterMethod: AdapterMethodSchema,
    quantizationMode: QuantizationModeSchema,
    preset: TrainingPresetSchema,
    config: TrainingRunConfigSchema,
    environment: Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]),
    seed: Type.Integer({ minimum: 0 }),
    computeTargetId: Type.Union([Type.String(), Type.Null()]),
    jobId: Type.Union([Type.String(), Type.Null()]),
    adapterVersionId: Type.Union([Type.String(), Type.Null()]),
    startedAt: Type.Union([Type.String(), Type.Null()]),
    finishedAt: Type.Union([Type.String(), Type.Null()]),
    failureCode: Type.Union([Type.String(), Type.Null()]),
    failureMessage: Type.Union([Type.String(), Type.Null()]),
    createdAt: Type.String({ minLength: 1 }),
    updatedAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const TrainingRunListResponseSchema = Type.Object(
  {
    items: Type.Array(TrainingRunSchema),
  },
  { additionalProperties: false },
);

export const CreateTrainingRunRequestSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 160 }),
    baseModelId: Type.String({ minLength: 1 }),
    datasetVersionId: Type.String({ minLength: 1 }),
    adapterName: Type.String({ minLength: 1, maxLength: 160 }),
    preset: TrainingPresetSchema,
    seed: Type.Optional(Type.Integer({ minimum: 0 })),
    quantizationMode: Type.Optional(QuantizationModeSchema),
    computeTargetId: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    custom: Type.Optional(
      Type.Object(
        {
          adapter: Type.Optional(
            Type.Partial(
              Type.Object({
                rank: Type.Integer({ minimum: 1, maximum: 256 }),
                alpha: Type.Integer({ minimum: 1, maximum: 1024 }),
                dropout: Type.Number({ minimum: 0, maximum: 1 }),
                targetModules: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
                bias: Type.Union([
                  Type.Literal('none'),
                  Type.Literal('all'),
                  Type.Literal('lora_only'),
                ]),
                modulesToSave: Type.Array(Type.String({ minLength: 1 })),
              }),
            ),
          ),
          optimization: Type.Optional(
            Type.Partial(
              Type.Object({
                learningRate: Type.Number({ exclusiveMinimum: 0 }),
                epochs: Type.Number({ exclusiveMinimum: 0 }),
                perDeviceTrainBatchSize: Type.Integer({ minimum: 1, maximum: 64 }),
                gradientAccumulationSteps: Type.Integer({ minimum: 1, maximum: 256 }),
                maxSeqLength: Type.Integer({ minimum: 32, maximum: 8192 }),
                warmupRatio: Type.Number({ minimum: 0, maximum: 1 }),
                weightDecay: Type.Number({ minimum: 0 }),
                lrSchedulerType: Type.String({ minLength: 1 }),
                gradientCheckpointing: Type.Boolean(),
                loggingSteps: Type.Integer({ minimum: 1 }),
                evalSteps: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
                saveSteps: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
                maxSteps: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
              }),
            ),
          ),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export const TrainingPresetCatalogSchema = Type.Object(
  {
    items: Type.Array(
      Type.Object(
        {
          preset: TrainingPresetSchema,
          label: Type.String(),
          description: Type.String(),
          config: TrainingRunConfigSchema,
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export type TrainingPreset = Static<typeof TrainingPresetSchema>;
export type TrainingMethod = Static<typeof TrainingMethodSchema>;
export type AdapterMethod = Static<typeof AdapterMethodSchema>;
export type QuantizationMode = Static<typeof QuantizationModeSchema>;
export type LoraAdapterConfig = Static<typeof LoraAdapterConfigSchema>;
export type QuantizationConfig = Static<typeof QuantizationConfigSchema>;
export type OptimizationConfig = Static<typeof OptimizationConfigSchema>;
export type TrainingRunConfig = Static<typeof TrainingRunConfigSchema>;
export type TrainingJobSpec = Static<typeof TrainingJobSpecSchema>;
export type TrainingRunStatus = Static<typeof TrainingRunStatusSchema>;
export type TrainingRun = Static<typeof TrainingRunSchema>;
export type TrainingRunListResponse = Static<typeof TrainingRunListResponseSchema>;
export type CreateTrainingRunRequest = Static<typeof CreateTrainingRunRequestSchema>;
export type TrainingPresetCatalog = Static<typeof TrainingPresetCatalogSchema>;
