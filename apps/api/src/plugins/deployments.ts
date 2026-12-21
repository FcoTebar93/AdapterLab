import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { pollRunningDeployments } from '../adapters/process/deployment-supervisor.js';

async function deploymentsPlugin(app: FastifyInstance): Promise<void> {
  const stopPolling = await pollRunningDeployments(
    app.container.unitOfWork.ports.deployments,
    app.log,
    app.config.deploymentHealthPollMs,
  );

  app.addHook('onClose', async () => {
    stopPolling();
  });
}

export default fp(deploymentsPlugin, {
  name: 'deployments-supervisor',
  dependencies: ['db', 'config', 'container'],
});
