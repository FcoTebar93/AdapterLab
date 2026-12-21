import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import Fastify from 'fastify';
import type { AppConfig } from './config.js';
import { adapterRoutes } from './adapters/http/adapters.routes.js';
import { agentRoutes } from './adapters/http/agents.routes.js';
import { datasetRoutes } from './adapters/http/datasets.routes.js';
import { deploymentRoutes } from './adapters/http/deployments.routes.js';
import { evaluationRoutes } from './adapters/http/evaluations.routes.js';
import { jobRoutes } from './adapters/http/jobs.routes.js';
import { modelRoutes } from './adapters/http/models.routes.js';
import { projectRoutes } from './adapters/http/projects.routes.js';
import { systemRoutes } from './adapters/http/system.routes.js';
import { trainingRoutes } from './adapters/http/training.routes.js';
import agentsPlugin from './plugins/agents.js';
import configPlugin from './plugins/config.js';
import containerPlugin from './plugins/container.js';
import dbPlugin from './plugins/db.js';
import deploymentsPlugin from './plugins/deployments.js';
import outboxPlugin from './plugins/outbox.js';
import redisPlugin from './plugins/redis.js';

export type BuildAppOptions = {
  config?: AppConfig;
  logger?: boolean | object;
  enableOutbox?: boolean;
  enableDeploymentSupervisor?: boolean;
  enableRemoteAgentSweep?: boolean;
};

export async function buildApp(options: BuildAppOptions = {}) {
  const app = Fastify({
    logger: options.logger ?? true,
  });

  await app.register(configPlugin, { config: options.config });
  await app.register(cors, {
    origin: app.config.corsOrigins,
  });
  await app.register(sensible);
  await app.register(dbPlugin);
  await app.register(redisPlugin);
  await app.register(containerPlugin);
  if (options.enableOutbox !== false) {
    await app.register(outboxPlugin);
  }
  if (options.enableDeploymentSupervisor !== false) {
    await app.register(deploymentsPlugin);
  }
  if (options.enableRemoteAgentSweep !== false) {
    await app.register(agentsPlugin);
  }

  await app.register(systemRoutes, { prefix: '/api/v1' });
  await app.register(projectRoutes, { prefix: '/api/v1' });
  await app.register(modelRoutes, { prefix: '/api/v1' });
  await app.register(datasetRoutes, { prefix: '/api/v1' });
  await app.register(jobRoutes, { prefix: '/api/v1' });
  await app.register(trainingRoutes, { prefix: '/api/v1' });
  await app.register(adapterRoutes, { prefix: '/api/v1' });
  await app.register(evaluationRoutes, { prefix: '/api/v1' });
  await app.register(deploymentRoutes, { prefix: '/api/v1' });
  await app.register(agentRoutes, { prefix: '/api/v1' });

  return app;
}
