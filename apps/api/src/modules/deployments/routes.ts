import {
  CreateDeploymentRequestSchema,
  DeploymentChatRequestSchema,
  DeploymentChatResponseSchema,
  DeploymentListResponseSchema,
  DeploymentSchema,
} from '@adapterlab/contracts';
import type { FastifyPluginAsync } from 'fastify';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';
import {
  DeploymentNotFoundError,
  DeploymentValidationError,
  chatCompletions,
  createDeployment,
  getDeployment,
  listDeployments,
  stopDeployment,
} from './service.js';

export const deploymentRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/projects/:projectId/deployments',
    {
      schema: {
        response: {
          200: DeploymentListResponseSchema,
        },
      },
    },
    async (request) => {
      const { projectId } = request.params as { projectId: string };
      try {
        return { items: await listDeployments(app.drizzle, projectId) };
      } catch (error) {
        return mapDeploymentError(app, error);
      }
    },
  );

  app.post(
    '/projects/:projectId/deployments',
    {
      schema: {
        response: {
          201: DeploymentSchema,
        },
      },
    },
    async (request, reply) => {
      const { projectId } = request.params as { projectId: string };
      try {
        const body = parseWithSchema(CreateDeploymentRequestSchema, request.body);
        const deployment = await createDeployment(
          app.drizzle,
          app.config,
          app.log,
          projectId,
          body,
        );
        return reply.code(201).send(deployment);
      } catch (error) {
        return mapDeploymentError(app, error);
      }
    },
  );

  app.get(
    '/deployments/:id',
    {
      schema: {
        response: {
          200: DeploymentSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await getDeployment(app.drizzle, id);
      } catch (error) {
        return mapDeploymentError(app, error);
      }
    },
  );

  app.post(
    '/deployments/:id/stop',
    {
      schema: {
        response: {
          200: DeploymentSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await stopDeployment(app.drizzle, app.config, app.log, id);
      } catch (error) {
        return mapDeploymentError(app, error);
      }
    },
  );

  app.post(
    '/deployments/:id/chat/completions',
    {
      schema: {
        response: {
          200: DeploymentChatResponseSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        const body = parseWithSchema(DeploymentChatRequestSchema, request.body);
        return await chatCompletions(app.drizzle, id, body);
      } catch (error) {
        return mapDeploymentError(app, error);
      }
    },
  );
};

function mapDeploymentError(
  app: {
    httpErrors: {
      badRequest: (m: string) => Error;
      notFound: (m: string) => Error;
    };
  },
  error: unknown,
): never {
  if (error instanceof RequestValidationError || error instanceof DeploymentValidationError) {
    throw app.httpErrors.badRequest(error.message);
  }
  if (error instanceof DeploymentNotFoundError) {
    throw app.httpErrors.notFound(error.message);
  }
  throw error;
}
