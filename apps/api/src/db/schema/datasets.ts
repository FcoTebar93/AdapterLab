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
import { projects } from './projects.js';

export type DatasetVersionManifest = {
  schemaType: 'CONVERSATIONAL' | 'PROMPT_COMPLETION';
  format: 'JSONL';
  sourceFilename: string;
  validationFilename: string | null;
  splitMode: 'NONE' | 'EXPLICIT' | 'DETERMINISTIC';
  validationRatio: number | null;
  seed: number | null;
  trainArtifactId: string | null;
  validationArtifactId: string | null;
  duplicateRowCount: number;
  sourceChecksumSha256: string;
};

export type DatasetValidationIssue = {
  line: number;
  code: string;
  message: string;
};

export type DatasetValidationReport = {
  acceptedRows: number;
  rejectedRows: number;
  duplicateRows: number;
  errors: DatasetValidationIssue[];
  warnings: DatasetValidationIssue[];
  truncated: boolean;
};

export const datasets = pgTable(
  'datasets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 160 }).notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('datasets_project_name_normalized_uidx').on(
      table.projectId,
      sql`lower(${table.name})`,
    ),
    index('datasets_project_id_idx').on(table.projectId),
  ],
);

export const datasetVersions = pgTable(
  'dataset_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    datasetId: uuid('dataset_id')
      .notNull()
      .references(() => datasets.id, { onDelete: 'restrict' }),
    versionNumber: integer('version_number').notNull(),
    format: varchar('format', { length: 32 }).notNull().default('JSONL'),
    schemaType: varchar('schema_type', { length: 48 }).notNull(),
    manifestJson: jsonb('manifest_json').$type<DatasetVersionManifest>().notNull(),
    rowCount: bigint('row_count', { mode: 'number' }).notNull().default(0),
    trainRowCount: bigint('train_row_count', { mode: 'number' }).notNull().default(0),
    validationRowCount: bigint('validation_row_count', { mode: 'number' }).notNull().default(0),
    contentFingerprint: varchar('content_fingerprint', { length: 128 }).notNull(),
    sourceChecksum: varchar('source_checksum', { length: 128 }),
    status: varchar('status', { length: 24 }).notNull(),
    validationReportJson: jsonb('validation_report_json')
      .$type<DatasetValidationReport>()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: varchar('created_by', { length: 64 }).notNull().default('LOCAL_USER'),
  },
  (table) => [
    uniqueIndex('dataset_versions_dataset_version_uidx').on(table.datasetId, table.versionNumber),
    index('dataset_versions_dataset_id_idx').on(table.datasetId),
    index('dataset_versions_status_idx').on(table.status),
  ],
);

export type DatasetRow = typeof datasets.$inferSelect;
export type NewDatasetRow = typeof datasets.$inferInsert;
export type DatasetVersionRow = typeof datasetVersions.$inferSelect;
export type NewDatasetVersionRow = typeof datasetVersions.$inferInsert;
