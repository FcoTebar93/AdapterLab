import {
  CreateProjectRequestSchema,
  ProjectListResponseSchema,
  ProjectSchema,
  UpdateProjectRequestSchema,
} from '@adapterlab/contracts';
import type { FastifyPluginAsync } from 'fastify';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';
import {
  ProjectConflictError,
  ProjectNotFoundError,
  ProjectValidationError,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  updateProject,
} from './service.js';

export const projectRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/projects',
    {
      schema: {
        response: {
          200: ProjectListResponseSchema,
        },
      },
    },
    async () => ({ items: await listProjects(app.drizzle) }),
  );

  app.post(
    '/projects',
    {
      schema: {
        response: {
          201: ProjectSchema,
        },
      },
    },
    async (request, reply) => {
      try {
        const body = parseWithSchema(CreateProjectRequestSchema, request.body);
        const project = await createProject(app.drizzle, body);
        return reply.code(201).send(project);
      } catch (error) {
        return mapProjectError(app, error);
      }
    },
  );

  app.get(
    '/projects/:id',
    {
      schema: {
        response: {
          200: ProjectSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await getProject(app.drizzle, id);
      } catch (error) {
        return mapProjectError(app, error);
      }
    },
  );

  app.patch(
    '/projects/:id',
    {
      schema: {
        response: {
          200: ProjectSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        const body = parseWithSchema(UpdateProjectRequestSchema, request.body);
        return await updateProject(app.drizzle, id, body);
      } catch (error) {
        return mapProjectError(app, error);
      }
    },
  );

  app.delete('/projects/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      await deleteProject(app.drizzle, id);
      return reply.code(204).send();
    } catch (error) {
      return mapProjectError(app, error);
    }
  });
};

function mapProjectError(
  app: {
    httpErrors: {
      conflict: (msg: string) => Error;
      notFound: (msg: string) => Error;
      badRequest: (msg: string) => Error;
    };
  },
  error: unknown,
): never {
  if (error instanceof ProjectNotFoundError) {
    throw app.httpErrors.notFound(error.message);
  }
  if (error instanceof ProjectConflictError) {
    throw app.httpErrors.conflict(error.message);
  }
  if (error instanceof ProjectValidationError || error instanceof RequestValidationError) {
    throw app.httpErrors.badRequest(error.message);
  }
  throw error;
}
