import {
  CreateTrainingRunRequestSchema,
  TrainingPresetCatalogSchema,
  TrainingRunListResponseSchema,
  TrainingRunSchema,
} from '@adapterlab/contracts';
import type { FastifyPluginAsync } from 'fastify';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';
import { listPresetCatalog } from './presets.js';
import {
  TrainingNotFoundError,
  TrainingValidationError,
  createTrainingRun,
  getTrainingRun,
  listTrainingRuns,
} from './service.js';

export const trainingRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/training/presets',
    {
      schema: {
        response: {
          200: TrainingPresetCatalogSchema,
        },
      },
    },
    async () => ({ items: listPresetCatalog() }),
  );

  app.get(
    '/projects/:projectId/training-runs',
    {
      schema: {
        response: {
          200: TrainingRunListResponseSchema,
        },
      },
    },
    async (request) => {
      const { projectId } = request.params as { projectId: string };
      try {
        return { items: await listTrainingRuns(app.drizzle, projectId) };
      } catch (error) {
        return mapTrainingError(app, error);
      }
    },
  );

  app.post(
    '/projects/:projectId/training-runs',
    {
      schema: {
        response: {
          201: TrainingRunSchema,
        },
      },
    },
    async (request, reply) => {
      const { projectId } = request.params as { projectId: string };
      try {
        const body = parseWithSchema(CreateTrainingRunRequestSchema, request.body);
        const run = await createTrainingRun(app.drizzle, projectId, body);
        return reply.code(201).send(run);
      } catch (error) {
        return mapTrainingError(app, error);
      }
    },
  );

  app.get(
    '/training-runs/:id',
    {
      schema: {
        response: {
          200: TrainingRunSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await getTrainingRun(app.drizzle, id);
      } catch (error) {
        return mapTrainingError(app, error);
      }
    },
  );
};

function mapTrainingError(
  app: { httpErrors: { badRequest: (m: string) => Error; notFound: (m: string) => Error; conflict: (m: string) => Error } },
  error: unknown,
): never {
  if (error instanceof RequestValidationError || error instanceof TrainingValidationError) {
    throw app.httpErrors.badRequest(error.message);
  }
  if (error instanceof TrainingNotFoundError) {
    throw app.httpErrors.notFound(error.message);
  }
  throw error;
}
