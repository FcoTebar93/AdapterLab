import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { startOutboxDispatcher } from '../modules/jobs/outbox.js';

async function outboxPlugin(app: FastifyInstance): Promise<void> {
  const stop = startOutboxDispatcher({
    db: app.drizzle,
    redis: app.redis,
    log: app.log,
    pollIntervalMs: app.config.outboxPollIntervalMs,
  });

  app.addHook('onClose', async () => {
    stop();
  });
}

export default fp(outboxPlugin, {
  name: 'outbox',
  dependencies: ['db', 'redis', 'config'],
});
