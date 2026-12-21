import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { createContainer, type AppContainer } from '../composition/container.js';

declare module 'fastify' {
  interface FastifyInstance {
    container: AppContainer;
  }
}

async function containerPlugin(app: FastifyInstance): Promise<void> {
  app.decorate(
    'container',
    createContainer({
      config: app.config,
      db: app.drizzle,
      sql: app.db,
      redis: app.redis,
      log: app.log,
    }),
  );

  try {
    await app.container.computeTargets.ensureLocalComputeTarget();
  } catch (error) {
    app.log.warn(
      { err: error },
      'Could not seed local compute target (run migrations if tables are missing)',
    );
  }
}

export default fp(containerPlugin, {
  name: 'container',
  dependencies: ['config', 'db', 'redis'],
});
