import {
  BaseModelListResponseSchema,
  ModelSearchResponseSchema,
  ResolveModelRequestSchema,
  ResolveModelResponseSchema,
} from '@adapterlab/contracts';
import type { FastifyPluginAsync } from 'fastify';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';
import { HuggingFaceClient } from './huggingface.js';
import { ModelServiceError, listResolvedModels, resolveModel, searchModels } from './service.js';

export const modelRoutes: FastifyPluginAsync = async (app) => {
  const client = new HuggingFaceClient({
    token: app.config.hfToken,
  });

  app.get(
    '/models/search',
    {
      schema: {
        response: {
          200: ModelSearchResponseSchema,
        },
      },
    },
    async (request) => {
      const { q } = request.query as { q?: string };
      try {
        return await searchModels(q ?? '', client);
      } catch (error) {
        return mapModelError(app, error);
      }
    },
  );

  app.post(
    '/models/resolve',
    {
      schema: {
        response: {
          200: ResolveModelResponseSchema,
        },
      },
    },
    async (request) => {
      try {
        const body = parseWithSchema(ResolveModelRequestSchema, request.body);
        return await resolveModel(app.drizzle, body, client);
      } catch (error) {
        return mapModelError(app, error);
      }
    },
  );

  app.get(
    '/models',
    {
      schema: {
        response: {
          200: BaseModelListResponseSchema,
        },
      },
    },
    async () => ({ items: await listResolvedModels(app.drizzle) }),
  );
};

function mapModelError(
  app: {
    httpErrors: {
      badRequest: (msg: string) => Error;
      notFound: (msg: string) => Error;
      badGateway: (msg: string) => Error;
    };
  },
  error: unknown,
): never {
  if (error instanceof RequestValidationError) {
    throw app.httpErrors.badRequest(error.message);
  }
  if (error instanceof ModelServiceError) {
    if (error.statusCode === 404) {
      throw app.httpErrors.notFound(error.message);
    }
    if (error.statusCode === 502) {
      throw app.httpErrors.badGateway(error.message);
    }
    throw app.httpErrors.badRequest(error.message);
  }
  throw error;
}
