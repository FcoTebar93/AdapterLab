import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { markStaleRemoteAgents } from '../modules/agents/service.js';

async function agentsPlugin(app: FastifyInstance): Promise<void> {
  const staleMs = 90_000;
  let stopped = false;

  const tick = async () => {
    if (stopped) return;
    try {
      const count = await markStaleRemoteAgents(app.drizzle, staleMs);
      if (count > 0) {
        app.log.info({ count }, 'Marked stale remote agents OFFLINE');
      }
    } catch (error) {
      app.log.warn({ err: error }, 'Remote agent stale sweep failed');
    }
    if (!stopped) setTimeout(() => void tick(), 30_000);
  };

  setTimeout(() => void tick(), 15_000);

  app.addHook('onClose', async () => {
    stopped = true;
  });
}

export default fp(agentsPlugin, {
  name: 'remote-agents',
  dependencies: ['db', 'config'],
});
