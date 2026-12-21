import fp from 'fastify-plugin';
import postgres, { type Sql } from 'postgres';
import type { FastifyInstance } from 'fastify';
import { createDrizzle, type AppDatabase } from '../db/client.js';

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

  app.addHook('onClose', async () => {
    await sql.end({ timeout: 5 });
  });
}

export default fp(dbPlugin, {
  name: 'db',
  dependencies: ['config'],
});
