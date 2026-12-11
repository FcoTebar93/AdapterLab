import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { loadConfig, type AppConfig } from '../config.js';

declare module 'fastify' {
  interface FastifyInstance {
    config: AppConfig;
  }
}

async function configPlugin(app: FastifyInstance, options: { config?: AppConfig }): Promise<void> {
  const config = options.config ?? loadConfig();
  app.decorate('config', config);
}

export default fp(configPlugin, {
  name: 'config',
});
