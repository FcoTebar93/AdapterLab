import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { Sql } from 'postgres';
import * as schema from './schema/index.js';

export type AppDatabase = PostgresJsDatabase<typeof schema>;

export function createDrizzle(sql: Sql): AppDatabase {
  return drizzle(sql, { schema });
}

export { schema };
