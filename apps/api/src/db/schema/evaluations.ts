import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { artifacts } from './artifacts.js';
import { adapterVersions } from './training.js';
import { baseModels } from './base-models.js';
import { datasetVersions } from './datasets.js';
import { jobs } from './jobs.js';
import { projects } from './projects.js';

export type EvaluationRunConfig = {
  schemaVersion: 1;
  seed: number;
  maxSamples: number;
  maxNewTokens: number;
  temperature: number;
  topP: number;
  doSample: boolean;
  compatibilityMode: boolean;
  computeLoss: boolean;
};

export type EvaluationSummary = {
  sampleCount: number;
  baseTokenCount: number;
  adapterTokenCount: number;
  baseLatencyMsTotal: number;
  adapterLatencyMsTotal: number;
  baseLatencyMsAvg: number;
  adapterLatencyMsAvg: number;
  baseLossAvg: number | null;
  adapterLossAvg: number | null;
  basePerplexityAvg: number | null;
  adapterPerplexityAvg: number | null;
  notes: string[];
};

export const evaluationRuns = pgTable(
  'evaluation_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 160 }).notNull(),
    adapterVersionId: uuid('adapter_version_id')
      .notNull()
      .references(() => adapterVersions.id, { onDelete: 'restrict' }),
    datasetVersionId: uuid('dataset_version_id')
      .notNull()
      .references(() => datasetVersions.id, { onDelete: 'restrict' }),
    baseModelId: uuid('base_model_id')
      .notNull()
      .references(() => baseModels.id, { onDelete: 'restrict' }),
    status: varchar('status', { length: 32 }).notNull(),
    configJson: jsonb('config_json').$type<EvaluationRunConfig>().notNull(),
    summaryJson: jsonb('summary_json').$type<EvaluationSummary | null>(),
    reportArtifactId: uuid('report_artifact_id').references(() => artifacts.id, {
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
    index('evaluation_runs_project_created_idx').on(table.projectId, table.createdAt),
    index('evaluation_runs_adapter_created_idx').on(table.adapterVersionId, table.createdAt),
    index('evaluation_runs_status_idx').on(table.status),
    uniqueIndex('evaluation_runs_job_id_uidx')
      .on(table.jobId)
      .where(sql`${table.jobId} is not null`),
  ],
);

export type EvaluationRunRow = typeof evaluationRuns.$inferSelect;
export type NewEvaluationRunRow = typeof evaluationRuns.$inferInsert;
