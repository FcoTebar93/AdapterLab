import {
  CreateEvaluationRunRequestSchema,
  EvaluationReportResponseSchema,
  EvaluationRunListResponseSchema,
  EvaluationRunSchema,
} from '@adapterlab/contracts';
import type { FastifyPluginAsync } from 'fastify';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';
import {
  EvaluationNotFoundError,
  EvaluationValidationError,
  createEvaluationRun,
  getEvaluationReport,
  getEvaluationRun,
  listEvaluationRuns,
} from './service.js';

export const evaluationRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/projects/:projectId/evaluation-runs',
    {
      schema: {
        response: {
          200: EvaluationRunListResponseSchema,
        },
      },
    },
    async (request) => {
      const { projectId } = request.params as { projectId: string };
      const query = request.query as { adapterVersionId?: string };
      try {
        return {
          items: await listEvaluationRuns(app.drizzle, projectId, query.adapterVersionId),
        };
      } catch (error) {
        return mapEvaluationError(app, error);
      }
    },
  );

  app.post(
    '/projects/:projectId/evaluation-runs',
    {
      schema: {
        response: {
          201: EvaluationRunSchema,
        },
      },
    },
    async (request, reply) => {
      const { projectId } = request.params as { projectId: string };
      try {
        const body = parseWithSchema(CreateEvaluationRunRequestSchema, request.body);
        const run = await createEvaluationRun(app.drizzle, projectId, body);
        return reply.code(201).send(run);
      } catch (error) {
        return mapEvaluationError(app, error);
      }
    },
  );

  app.get(
    '/evaluation-runs/:id',
    {
      schema: {
        response: {
          200: EvaluationRunSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await getEvaluationRun(app.drizzle, id);
      } catch (error) {
        return mapEvaluationError(app, error);
      }
    },
  );

  app.get(
    '/evaluation-runs/:id/report',
    {
      schema: {
        response: {
          200: EvaluationReportResponseSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await getEvaluationReport(app.drizzle, app.container.storage, id);
      } catch (error) {
        return mapEvaluationError(app, error);
      }
    },
  );
};

function mapEvaluationError(
  app: {
    httpErrors: {
      badRequest: (m: string) => Error;
      notFound: (m: string) => Error;
    };
  },
  error: unknown,
): never {
  if (error instanceof RequestValidationError || error instanceof EvaluationValidationError) {
    throw app.httpErrors.badRequest(error.message);
  }
  if (error instanceof EvaluationNotFoundError) {
    throw app.httpErrors.notFound(error.message);
  }
  throw error;
}
