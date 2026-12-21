import { sql } from 'drizzle-orm';
import {
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { baseModels } from './base-models.js';
import { datasetVersions } from './datasets.js';
import { jobs } from './jobs.js';
import { projects } from './projects.js';
import { computeTargets } from './compute-targets.js';

export type TrainingRunConfig = {
  schemaVersion: 1;
  trainingMethod: 'SFT';
  adapterMethod: 'LORA';
  quantizationMode: 'NONE' | '4BIT_NF4';
  preset: 'QUICK' | 'BALANCED' | 'CUSTOM';
  seed: number;
  adapterName: string;
  adapter: {
    method: 'LORA';
    rank: number;
    alpha: number;
    dropout: number;
    targetModules: string[];
    bias: 'none' | 'all' | 'lora_only';
    modulesToSave: string[];
  };
  quantization: {
    mode: 'NONE' | '4BIT_NF4';
    computeDtype: string | null;
    doubleQuant: boolean | null;
  };
  optimization: {
    learningRate: number;
    epochs: number;
    perDeviceTrainBatchSize: number;
    gradientAccumulationSteps: number;
    maxSeqLength: number;
    warmupRatio: number;
    weightDecay: number;
    lrSchedulerType: string;
    gradientCheckpointing: boolean;
    loggingSteps: number;
    evalSteps: number | null;
    saveSteps: number | null;
    maxSteps: number | null;
  };
};

export type TrainingEnvironment = {
  pythonVersion: string | null;
  torchVersion: string | null;
  transformersVersion: string | null;
  peftVersion: string | null;
  trlVersion: string | null;
  bitsandbytesVersion: string | null;
  cudaAvailable: boolean;
  gpuName: string | null;
  workerVersion: string | null;
  os: string | null;
  quantization?: {
    mode: 'NONE' | '4BIT_NF4';
    computeDtype: string | null;
    doubleQuant: boolean | null;
  };
};

export const trainingRuns = pgTable(
  'training_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 160 }).notNull(),
    status: varchar('status', { length: 32 }).notNull(),
    baseModelId: uuid('base_model_id')
      .notNull()
      .references(() => baseModels.id, { onDelete: 'restrict' }),
    datasetVersionId: uuid('dataset_version_id')
      .notNull()
      .references(() => datasetVersions.id, { onDelete: 'restrict' }),
    trainingMethod: varchar('training_method', { length: 24 }).notNull().default('SFT'),
    adapterMethod: varchar('adapter_method', { length: 24 }).notNull().default('LORA'),
    quantizationMode: varchar('quantization_mode', { length: 24 }).notNull().default('NONE'),
    preset: varchar('preset', { length: 24 }).notNull(),
    configJson: jsonb('config_json').$type<TrainingRunConfig>().notNull(),
    environmentJson: jsonb('environment_json').$type<TrainingEnvironment | null>(),
    seed: bigint('seed', { mode: 'number' }).notNull(),
    computeTargetId: uuid('compute_target_id').references(() => computeTargets.id, {
      onDelete: 'restrict',
    }),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'restrict' }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    failureCode: varchar('failure_code', { length: 64 }),
    failureMessage: text('failure_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('training_runs_project_created_idx').on(table.projectId, table.createdAt),
    index('training_runs_status_idx').on(table.status),
    uniqueIndex('training_runs_job_id_uidx')
      .on(table.jobId)
      .where(sql`${table.jobId} is not null`),
  ],
);

export const adapters = pgTable(
  'adapters',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 160 }).notNull(),
    description: text('description'),
    baseModelId: uuid('base_model_id')
      .notNull()
      .references(() => baseModels.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('adapters_project_name_normalized_uidx').on(
      table.projectId,
      sql`lower(${table.name})`,
    ),
    index('adapters_project_id_idx').on(table.projectId),
  ],
);

export type AdapterArtifactManifest = {
  files: Array<{
    relativePath: string;
    checksumSha256: string;
    sizeBytes: number;
  }>;
  rootStorageKey: string;
};

export type AdapterTrainingManifest = {
  trainingRunId: string | null;
  datasetVersionId: string | null;
  datasetFingerprint: string | null;
  baseModelId: string;
  baseModelRevision: string;
  seed: number | null;
  resolvedConfig: TrainingRunConfig | null;
  environment: TrainingEnvironment | null;
  softwareVersions: Record<string, string | null>;
  imported?: boolean;
  source?: string;
};

export const adapterVersions = pgTable(
  'adapter_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    adapterId: uuid('adapter_id')
      .notNull()
      .references(() => adapters.id, { onDelete: 'restrict' }),
    versionNumber: integer('version_number').notNull(),
    trainingRunId: uuid('training_run_id').references(() => trainingRuns.id, {
      onDelete: 'restrict',
    }),
    baseModelId: uuid('base_model_id')
      .notNull()
      .references(() => baseModels.id, { onDelete: 'restrict' }),
    peftType: varchar('peft_type', { length: 24 }).notNull().default('LORA'),
    adapterConfigJson: jsonb('adapter_config_json').$type<Record<string, unknown>>().notNull(),
    trainingManifestJson: jsonb('training_manifest_json')
      .$type<AdapterTrainingManifest>()
      .notNull(),
    artifactManifestJson: jsonb('artifact_manifest_json')
      .$type<AdapterArtifactManifest>()
      .notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    totalBytes: bigint('total_bytes', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('adapter_versions_adapter_version_uidx').on(table.adapterId, table.versionNumber),
    uniqueIndex('adapter_versions_training_run_uidx')
      .on(table.trainingRunId)
      .where(sql`${table.trainingRunId} is not null`),
    index('adapter_versions_adapter_id_idx').on(table.adapterId),
    index('adapter_versions_status_idx').on(table.status),
  ],
);

export type TrainingRunRow = typeof trainingRuns.$inferSelect;
export type NewTrainingRunRow = typeof trainingRuns.$inferInsert;
export type AdapterRow = typeof adapters.$inferSelect;
export type NewAdapterRow = typeof adapters.$inferInsert;
export type AdapterVersionRow = typeof adapterVersions.$inferSelect;
export type NewAdapterVersionRow = typeof adapterVersions.$inferInsert;
