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
import { sql } from 'drizzle-orm';
import { artifacts } from './artifacts.js';
import { adapterVersions } from './training.js';
import { projects } from './projects.js';

export type DeploymentConfig = {
  schemaVersion: 1;
  runtime: 'TRANSFORMERS_PEFT';
  host: '127.0.0.1';
  maxNewTokens: number;
  temperature: number;
  topP: number;
  dtype: 'auto' | 'float16' | 'bfloat16' | 'float32';
  trustRemoteCode: false;
};

export type DeploymentHealth = {
  ok: boolean;
  checkedAt: string;
  statusCode: number | null;
  latencyMs: number | null;
  detail: string | null;
  modelLoaded: boolean | null;
};

export const deployments = pgTable(
  'deployments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    adapterVersionId: uuid('adapter_version_id')
      .notNull()
      .references(() => adapterVersions.id, { onDelete: 'restrict' }),
    runtime: varchar('runtime', { length: 32 }).notNull().default('TRANSFORMERS_PEFT'),
    status: varchar('status', { length: 24 }).notNull(),
    host: varchar('host', { length: 64 }).notNull().default('127.0.0.1'),
    port: integer('port'),
    processId: bigint('process_id', { mode: 'number' }),
    configJson: jsonb('config_json').$type<DeploymentConfig>().notNull(),
    healthJson: jsonb('health_json').$type<DeploymentHealth | null>(),
    logArtifactId: uuid('log_artifact_id').references(() => artifacts.id, {
      onDelete: 'restrict',
    }),
    startJobId: uuid('start_job_id'),
    stopJobId: uuid('stop_job_id'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    stoppedAt: timestamp('stopped_at', { withTimezone: true }),
    failureCode: varchar('failure_code', { length: 64 }),
    failureMessage: text('failure_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('deployments_project_status_idx').on(table.projectId, table.status),
    index('deployments_project_created_idx').on(table.projectId, table.createdAt),
    uniqueIndex('deployments_active_gpu_uidx')
      .on(table.projectId)
      .where(
        sql`${table.status} in ('QUEUED', 'STARTING', 'RUNNING', 'UNHEALTHY', 'STOPPING')`,
      ),
  ],
);

export type DeploymentRow = typeof deployments.$inferSelect;
export type NewDeploymentRow = typeof deployments.$inferInsert;
