import { Type, type Static } from '@sinclair/typebox';

export const AdapterVersionStatusSchema = Type.Union([
  Type.Literal('REGISTERING'),
  Type.Literal('READY'),
  Type.Literal('INVALID'),
  Type.Literal('DELETED'),
]);

export const AdapterArtifactFileSchema = Type.Object(
  {
    relativePath: Type.String({ minLength: 1 }),
    checksumSha256: Type.String({ minLength: 64, maxLength: 64 }),
    sizeBytes: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export const AdapterArtifactManifestSchema = Type.Object(
  {
    files: Type.Array(AdapterArtifactFileSchema),
    rootStorageKey: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const AdapterSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    name: Type.String({ minLength: 1, maxLength: 160 }),
    description: Type.Union([Type.String(), Type.Null()]),
    baseModelId: Type.String({ minLength: 1 }),
    baseModelIdLabel: Type.Union([Type.String(), Type.Null()]),
    baseModelRevision: Type.Union([Type.String(), Type.Null()]),
    versionCount: Type.Integer({ minimum: 0 }),
    latestVersionNumber: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
    createdAt: Type.String({ minLength: 1 }),
    updatedAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const AdapterListResponseSchema = Type.Object(
  {
    items: Type.Array(AdapterSchema),
  },
  { additionalProperties: false },
);

export const AdapterVersionLineageSchema = Type.Object(
  {
    trainingRunId: Type.Union([Type.String(), Type.Null()]),
    trainingRunName: Type.Union([Type.String(), Type.Null()]),
    datasetVersionId: Type.Union([Type.String(), Type.Null()]),
    datasetFingerprint: Type.Union([Type.String(), Type.Null()]),
    baseModelId: Type.String({ minLength: 1 }),
    baseModelProvider: Type.Union([Type.String(), Type.Null()]),
    baseModelIdLabel: Type.Union([Type.String(), Type.Null()]),
    baseModelRevision: Type.String({ minLength: 1 }),
    seed: Type.Union([Type.Integer(), Type.Null()]),
    quantizationMode: Type.Union([Type.String(), Type.Null()]),
    preset: Type.Union([Type.String(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const AdapterVersionSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    adapterId: Type.String({ minLength: 1 }),
    adapterName: Type.String({ minLength: 1 }),
    projectId: Type.String({ minLength: 1 }),
    versionNumber: Type.Integer({ minimum: 1 }),
    trainingRunId: Type.Union([Type.String(), Type.Null()]),
    baseModelId: Type.String({ minLength: 1 }),
    peftType: Type.Literal('LORA'),
    status: AdapterVersionStatusSchema,
    totalBytes: Type.Integer({ minimum: 0 }),
    adapterConfig: Type.Record(Type.String(), Type.Unknown()),
    trainingManifest: Type.Record(Type.String(), Type.Unknown()),
    artifactManifest: AdapterArtifactManifestSchema,
    lineage: AdapterVersionLineageSchema,
    contentFingerprint: Type.String({ minLength: 1 }),
    createdAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const AdapterVersionListResponseSchema = Type.Object(
  {
    items: Type.Array(AdapterVersionSchema),
  },
  { additionalProperties: false },
);

export const AdapterExportFormatSchema = Type.Union([
  Type.Literal('ZIP'),
  Type.Literal('FOLDER'),
]);

export const AdapterExportResultSchema = Type.Object(
  {
    adapterVersionId: Type.String({ minLength: 1 }),
    format: AdapterExportFormatSchema,
    filename: Type.String({ minLength: 1 }),
    contentType: Type.String({ minLength: 1 }),
    sizeBytes: Type.Integer({ minimum: 0 }),
    checksumSha256: Type.String({ minLength: 64, maxLength: 64 }),
    /** Absolute path for FOLDER exports under the local data dir; null for streamed ZIP. */
    localPath: Type.Union([Type.String(), Type.Null()]),
    fileCount: Type.Integer({ minimum: 0 }),
    contentFingerprint: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const ImportAdapterRequestFieldsSchema = Type.Object(
  {
    adapterName: Type.String({ minLength: 1, maxLength: 160 }),
    baseModelId: Type.String({ minLength: 1 }),
    description: Type.Optional(Type.Union([Type.String({ maxLength: 2000 }), Type.Null()])),
  },
  { additionalProperties: false },
);

export type AdapterVersionStatus = Static<typeof AdapterVersionStatusSchema>;
export type AdapterArtifactFile = Static<typeof AdapterArtifactFileSchema>;
export type AdapterArtifactManifest = Static<typeof AdapterArtifactManifestSchema>;
export type Adapter = Static<typeof AdapterSchema>;
export type AdapterListResponse = Static<typeof AdapterListResponseSchema>;
export type AdapterVersionLineage = Static<typeof AdapterVersionLineageSchema>;
export type AdapterVersion = Static<typeof AdapterVersionSchema>;
export type AdapterVersionListResponse = Static<typeof AdapterVersionListResponseSchema>;
export type AdapterExportFormat = Static<typeof AdapterExportFormatSchema>;
export type AdapterExportResult = Static<typeof AdapterExportResultSchema>;
export type ImportAdapterRequestFields = Static<typeof ImportAdapterRequestFieldsSchema>;
