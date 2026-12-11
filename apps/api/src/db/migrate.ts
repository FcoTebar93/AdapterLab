import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { loadConfig } from '../config.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const sql = postgres(config.databaseUrl, { max: 1 });
  const db = drizzle(sql);
  const migrationsFolder = join(dirname(fileURLToPath(import.meta.url)), '../../drizzle');

  try {
    await migrate(db, { migrationsFolder });
    console.log(`Migrations applied from ${migrationsFolder}`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
