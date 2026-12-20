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
      redis: app.redis,
    }),
  );
}

export default fp(containerPlugin, {
  name: 'container',
  dependencies: ['config', 'db', 'redis'],
});
