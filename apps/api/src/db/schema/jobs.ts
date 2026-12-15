import {
  bigint,
  bigserial,
  doublePrecision,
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
import { computeTargets } from './compute-targets.js';
import { projects } from './projects.js';

export type JobPayload = {
  schemaVersion: number;
  kind: string;
  [key: string]: unknown;
};

export type JobEventPayload = Record<string, unknown>;

export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    kind: varchar('kind', { length: 24 }).notNull(),
    status: varchar('status', { length: 32 }).notNull(),
    payloadJson: jsonb('payload_json').$type<JobPayload>().notNull(),
    schemaVersion: integer('schema_version').notNull().default(1),
    attempt: integer('attempt').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    idempotencyKey: varchar('idempotency_key', { length: 160 }).notNull(),
    computeTargetId: uuid('compute_target_id').references(() => computeTargets.id, {
      onDelete: 'restrict',
    }),
    deploymentId: uuid('deployment_id'),
    workerId: varchar('worker_id', { length: 128 }),
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    cancelRequestedAt: timestamp('cancel_requested_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    errorCode: varchar('error_code', { length: 64 }),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('jobs_project_idempotency_uidx').on(table.projectId, table.idempotencyKey),
    index('jobs_status_created_idx').on(table.status, table.createdAt),
    index('jobs_project_created_idx').on(table.projectId, table.createdAt),
    index('jobs_lease_expires_idx').on(table.leaseExpiresAt),
  ],
);

export const jobEvents = pgTable(
  'job_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'restrict' }),
    eventType: varchar('event_type', { length: 32 }).notNull(),
    sequence: bigint('sequence', { mode: 'number' }).notNull(),
    payloadJson: jsonb('payload_json').$type<JobEventPayload>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('job_events_job_id_id_idx').on(table.jobId, table.id)],
);

export const jobMetrics = pgTable(
  'job_metrics',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'restrict' }),
    step: bigint('step', { mode: 'number' }),
    epoch: doublePrecision('epoch'),
    metricName: varchar('metric_name', { length: 80 }).notNull(),
    metricValue: doublePrecision('metric_value').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('job_metrics_job_metric_step_idx').on(table.jobId, table.metricName, table.step)],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    aggregateType: varchar('aggregate_type', { length: 32 }).notNull(),
    aggregateId: uuid('aggregate_id').notNull(),
    eventType: varchar('event_type', { length: 48 }).notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('outbox_events_unpublished_idx')
      .on(table.createdAt)
      .where(sql`${table.publishedAt} is null`),
  ],
);

export type JobRow = typeof jobs.$inferSelect;
export type NewJobRow = typeof jobs.$inferInsert;
export type JobEventRow = typeof jobEvents.$inferSelect;
export type JobMetricRow = typeof jobMetrics.$inferSelect;
export type OutboxEventRow = typeof outboxEvents.$inferSelect;
