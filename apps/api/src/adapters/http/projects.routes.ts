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
} from '../../application/projects/project-use-cases.js';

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
    async () => ({ items: await app.container.projects.listProjects() }),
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
        const project = await app.container.projects.createProject(body);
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
        return await app.container.projects.getProject(id);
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
        return await app.container.projects.updateProject(id, body);
      } catch (error) {
        return mapProjectError(app, error);
      }
    },
  );

  app.delete('/projects/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      await app.container.projects.deleteProject(id);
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
