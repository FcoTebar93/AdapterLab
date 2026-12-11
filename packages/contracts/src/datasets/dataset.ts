import { Type, type Static } from '@sinclair/typebox';

export const DatasetSchemaTypeSchema = Type.Union([
  Type.Literal('CONVERSATIONAL'),
  Type.Literal('PROMPT_COMPLETION'),
]);

export const DatasetVersionStatusSchema = Type.Union([
  Type.Literal('VALIDATING'),
  Type.Literal('READY'),
  Type.Literal('INVALID'),
  Type.Literal('DELETING'),
]);

export const DatasetSplitModeSchema = Type.Union([
  Type.Literal('NONE'),
  Type.Literal('EXPLICIT'),
  Type.Literal('DETERMINISTIC'),
]);

export const DatasetValidationIssueSchema = Type.Object(
  {
    line: Type.Integer({ minimum: 1 }),
    code: Type.String({ minLength: 1 }),
    message: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const DatasetValidationReportSchema = Type.Object(
  {
    acceptedRows: Type.Integer({ minimum: 0 }),
    rejectedRows: Type.Integer({ minimum: 0 }),
    duplicateRows: Type.Integer({ minimum: 0 }),
    errors: Type.Array(DatasetValidationIssueSchema),
    warnings: Type.Array(DatasetValidationIssueSchema),
    truncated: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const DatasetVersionManifestSchema = Type.Object(
  {
    schemaType: DatasetSchemaTypeSchema,
    format: Type.Literal('JSONL'),
    sourceFilename: Type.String(),
    validationFilename: Type.Union([Type.String(), Type.Null()]),
    splitMode: DatasetSplitModeSchema,
    validationRatio: Type.Union([Type.Number(), Type.Null()]),
    seed: Type.Union([Type.Integer(), Type.Null()]),
    trainArtifactId: Type.Union([Type.String(), Type.Null()]),
    validationArtifactId: Type.Union([Type.String(), Type.Null()]),
    duplicateRowCount: Type.Integer({ minimum: 0 }),
    sourceChecksumSha256: Type.String({ minLength: 64, maxLength: 64 }),
  },
  { additionalProperties: false },
);

export const DatasetSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    name: Type.String({ minLength: 1, maxLength: 160 }),
    description: Type.Union([Type.String(), Type.Null()]),
    createdAt: Type.String({ minLength: 1 }),
    updatedAt: Type.String({ minLength: 1 }),
    deletedAt: Type.Union([Type.String(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const CreateDatasetRequestSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 160 }),
    description: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
  },
  { additionalProperties: false },
);

export const UpdateDatasetRequestSchema = Type.Object(
  {
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
    description: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
  },
  { additionalProperties: false },
);

export const DatasetListResponseSchema = Type.Object(
  {
    items: Type.Array(DatasetSchema),
  },
  { additionalProperties: false },
);

export const DatasetVersionSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    datasetId: Type.String({ minLength: 1 }),
    versionNumber: Type.Integer({ minimum: 1 }),
    format: Type.Literal('JSONL'),
    schemaType: DatasetSchemaTypeSchema,
    manifest: DatasetVersionManifestSchema,
    rowCount: Type.Integer({ minimum: 0 }),
    trainRowCount: Type.Integer({ minimum: 0 }),
    validationRowCount: Type.Integer({ minimum: 0 }),
    contentFingerprint: Type.String({ minLength: 1 }),
    sourceChecksum: Type.Union([Type.String(), Type.Null()]),
    status: DatasetVersionStatusSchema,
    validationReport: DatasetValidationReportSchema,
    createdAt: Type.String({ minLength: 1 }),
    createdBy: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const DatasetVersionListResponseSchema = Type.Object(
  {
    items: Type.Array(DatasetVersionSchema),
  },
  { additionalProperties: false },
);

export const CreateDatasetVersionRequestSchema = Type.Object(
  {
    schemaType: DatasetSchemaTypeSchema,
    splitMode: Type.Optional(DatasetSplitModeSchema),
    validationRatio: Type.Optional(Type.Union([Type.Number({ minimum: 0.05, maximum: 0.5 }), Type.Null()])),
    seed: Type.Optional(Type.Union([Type.Integer({ minimum: 0 }), Type.Null()])),
  },
  { additionalProperties: false },
);

export const DatasetPreviewRowSchema = Type.Object(
  {
    line: Type.Integer({ minimum: 1 }),
    split: Type.Union([Type.Literal('train'), Type.Literal('validation')]),
    record: Type.Unknown(),
  },
  { additionalProperties: false },
);

export const DatasetPreviewResponseSchema = Type.Object(
  {
    versionId: Type.String({ minLength: 1 }),
    items: Type.Array(DatasetPreviewRowSchema),
    truncated: Type.Boolean(),
  },
  { additionalProperties: false },
);

export type DatasetSchemaType = Static<typeof DatasetSchemaTypeSchema>;
export type DatasetVersionStatus = Static<typeof DatasetVersionStatusSchema>;
export type DatasetSplitMode = Static<typeof DatasetSplitModeSchema>;
export type DatasetValidationIssue = Static<typeof DatasetValidationIssueSchema>;
export type DatasetValidationReport = Static<typeof DatasetValidationReportSchema>;
export type DatasetVersionManifest = Static<typeof DatasetVersionManifestSchema>;
export type Dataset = Static<typeof DatasetSchema>;
export type CreateDatasetRequest = Static<typeof CreateDatasetRequestSchema>;
export type UpdateDatasetRequest = Static<typeof UpdateDatasetRequestSchema>;
export type DatasetListResponse = Static<typeof DatasetListResponseSchema>;
export type DatasetVersion = Static<typeof DatasetVersionSchema>;
export type DatasetVersionListResponse = Static<typeof DatasetVersionListResponseSchema>;
export type CreateDatasetVersionRequest = Static<typeof CreateDatasetVersionRequestSchema>;
export type DatasetPreviewRow = Static<typeof DatasetPreviewRowSchema>;
export type DatasetPreviewResponse = Static<typeof DatasetPreviewResponseSchema>;
