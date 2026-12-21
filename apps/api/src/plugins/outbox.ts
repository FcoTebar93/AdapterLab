import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { startOutboxDispatcher } from '../application/jobs/outbox.js';

async function outboxPlugin(app: FastifyInstance): Promise<void> {
  if (!app.container.jobQueue) {
    return;
  }

  const stop = startOutboxDispatcher({
    outbox: app.container.unitOfWork.ports.outbox,
    queue: app.container.jobQueue,
    log: app.log,
    pollIntervalMs: app.config.outboxPollIntervalMs,
  });

  app.addHook('onClose', async () => {
    stop();
  });
}

export default fp(outboxPlugin, {
  name: 'outbox',
  dependencies: ['db', 'redis', 'config', 'container'],
});
