import fp from 'fastify-plugin';
import postgres, { type Sql } from 'postgres';
import type { FastifyInstance } from 'fastify';
import { createDrizzle, type AppDatabase } from '../db/client.js';
import { ensureLocalComputeTarget } from '../modules/system/compute-targets.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: Sql;
    drizzle: AppDatabase;
  }
}

async function dbPlugin(app: FastifyInstance): Promise<void> {
  const sql = postgres(app.config.databaseUrl, {
    max: 5,
    idle_timeout: 20,
    connect_timeout: 5,
  });

  const drizzle = createDrizzle(sql);

  app.decorate('db', sql);
  app.decorate('drizzle', drizzle);

  try {
    await ensureLocalComputeTarget(drizzle);
  } catch (error) {
    app.log.warn(
      { err: error },
      'Could not seed local compute target (run migrations if tables are missing)',
    );
  }

  app.addHook('onClose', async () => {
    await sql.end({ timeout: 5 });
  });
}

export default fp(dbPlugin, {
  name: 'db',
  dependencies: ['config'],
});
