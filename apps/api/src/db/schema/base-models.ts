import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  jsonb,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  index,
} from 'drizzle-orm/pg-core';

export const baseModels = pgTable(
  'base_models',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: varchar('provider', { length: 32 }).notNull(),
    modelId: varchar('model_id', { length: 512 }).notNull(),
    revision: varchar('revision', { length: 128 }).notNull(),
    requestedRevision: varchar('requested_revision', { length: 128 }),
    architecture: varchar('architecture', { length: 128 }),
    taskType: varchar('task_type', { length: 64 }).notNull().default('CAUSAL_LM'),
    parameterCount: bigint('parameter_count', { mode: 'number' }),
    license: varchar('license', { length: 128 }),
    gated: boolean('gated').notNull().default(false),
    capabilitiesJson: jsonb('capabilities_json').$type<Record<string, unknown>>().notNull().default({}),
    modelCardJson: jsonb('model_card_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    lastResolvedAt: timestamp('last_resolved_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('base_models_provider_model_revision_uidx').on(
      table.provider,
      table.modelId,
      table.revision,
    ),
    index('base_models_provider_model_idx').on(table.provider, table.modelId),
    index('base_models_model_id_lower_idx').on(sql`lower(${table.modelId})`),
  ],
);

export type BaseModelRow = typeof baseModels.$inferSelect;
export type NewBaseModelRow = typeof baseModels.$inferInsert;
