import {
  bigint,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { computeTargets } from './compute-targets.js';
import { jobs } from './jobs.js';

export const artifactGrants = pgTable(
  'artifact_grants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    computeTargetId: uuid('compute_target_id')
      .notNull()
      .references(() => computeTargets.id, { onDelete: 'restrict' }),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'restrict' }),
    storageKey: text('storage_key').notNull(),
    direction: varchar('direction', { length: 16 }).notNull(),
    tokenHash: varchar('token_hash', { length: 256 }).notNull(),
    expectedChecksumSha256: varchar('expected_checksum_sha256', { length: 64 }),
    maxBytes: bigint('max_bytes', { mode: 'number' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('artifact_grants_token_hash_idx').on(table.tokenHash),
    index('artifact_grants_target_job_idx').on(table.computeTargetId, table.jobId),
  ],
);

export type ArtifactGrantRow = typeof artifactGrants.$inferSelect;
export type NewArtifactGrantRow = typeof artifactGrants.$inferInsert;
