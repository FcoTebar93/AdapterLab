import { index, jsonb, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { projects } from './projects.js';

export const computeTargets = pgTable(
  'compute_targets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 120 }).notNull(),
    providerType: varchar('provider_type', { length: 24 }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('OFFLINE'),
    capabilitiesJson: jsonb('capabilities_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }),
    agentTokenHash: varchar('agent_token_hash', { length: 256 }),
    tokenPrefix: varchar('token_prefix', { length: 16 }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('compute_targets_provider_status_idx').on(table.providerType, table.status)],
);

export type ComputeTargetRow = typeof computeTargets.$inferSelect;
export type NewComputeTargetRow = typeof computeTargets.$inferInsert;
