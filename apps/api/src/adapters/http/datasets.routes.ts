import {
  CreateDatasetRequestSchema,
  CreateDatasetVersionRequestSchema,
  DatasetListResponseSchema,
  DatasetPreviewResponseSchema,
  DatasetSchema,
  DatasetVersionListResponseSchema,
  DatasetVersionSchema,
  UpdateDatasetRequestSchema,
} from '@adapterlab/contracts';
import multipart from '@fastify/multipart';
import type { FastifyPluginAsync } from 'fastify';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';
import { cleanupStagingPaths, stageDatasetUpload } from './dataset-upload.js';
import {
  DatasetConflictError,
  DatasetNotFoundError,
  DatasetValidationError,
  DatasetVersionNotFoundError,
} from '../../application/datasets/dataset-use-cases.js';

export const datasetRoutes: FastifyPluginAsync = async (app) => {
  await app.register(multipart, {
    limits: {
      files: 2,
      fileSize: app.config.maxUploadBytes,
    },
  });

  app.get(
    '/projects/:projectId/datasets',
    {
      schema: {
        response: {
          200: DatasetListResponseSchema,
        },
      },
    },
    async (request) => {
      const { projectId } = request.params as { projectId: string };
      try {
        return { items: await app.container.datasets.listDatasets(projectId) };
      } catch (error) {
        return mapDatasetError(app, error);
      }
    },
  );

  app.post(
    '/projects/:projectId/datasets',
    {
      schema: {
        response: {
          201: DatasetSchema,
        },
      },
    },
    async (request, reply) => {
      const { projectId } = request.params as { projectId: string };
      try {
        const body = parseWithSchema(CreateDatasetRequestSchema, request.body);
        const dataset = await app.container.datasets.createDataset(projectId, body);
        return reply.code(201).send(dataset);
      } catch (error) {
        return mapDatasetError(app, error);
      }
    },
  );

  app.get(
    '/datasets/:id',
    {
      schema: {
        response: {
          200: DatasetSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await app.container.datasets.getDataset(id);
      } catch (error) {
        return mapDatasetError(app, error);
      }
    },
  );

  app.patch(
    '/datasets/:id',
    {
      schema: {
        response: {
          200: DatasetSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        const body = parseWithSchema(UpdateDatasetRequestSchema, request.body);
        return await app.container.datasets.updateDataset(id, body);
      } catch (error) {
        return mapDatasetError(app, error);
      }
    },
  );

  app.delete('/datasets/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      await app.container.datasets.softDeleteDataset(id);
      return reply.code(204).send();
    } catch (error) {
      return mapDatasetError(app, error);
    }
  });

  app.get(
    '/datasets/:id/versions',
    {
      schema: {
        response: {
          200: DatasetVersionListResponseSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return { items: await app.container.datasets.listDatasetVersions(id) };
      } catch (error) {
        return mapDatasetError(app, error);
      }
    },
  );

  app.post(
    '/datasets/:id/versions',
    {
      schema: {
        response: {
          201: DatasetVersionSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      let stagingPaths: string[] = [];

      try {
        const staged = await stageDatasetUpload({
          parts: request.parts(),
          storage: app.container.storage,
          maxUploadBytes: app.config.maxUploadBytes,
        });
        stagingPaths = staged.stagingPaths;

        const options = parseWithSchema(CreateDatasetVersionRequestSchema, {
          schemaType: staged.fields.schemaType,
          splitMode: staged.fields.splitMode || undefined,
          validationRatio:
            staged.fields.validationRatio !== undefined && staged.fields.validationRatio !== ''
              ? Number(staged.fields.validationRatio)
              : undefined,
          seed:
            staged.fields.seed !== undefined && staged.fields.seed !== ''
              ? Number(staged.fields.seed)
              : undefined,
        });

        const version = await app.container.datasets.createDatasetVersion(id, {
          trainPath: staged.trainPath,
          trainFilename: staged.trainFilename,
          validationPath: staged.validationPath,
          validationFilename: staged.validationFilename,
          options,
          maxRows: app.config.maxDatasetRows,
        });

        return reply.code(201).send(version);
      } catch (error) {
        return mapDatasetError(app, error);
      } finally {
        await cleanupStagingPaths(stagingPaths);
      }
    },
  );

  app.get(
    '/dataset-versions/:id',
    {
      schema: {
        response: {
          200: DatasetVersionSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await app.container.datasets.getDatasetVersion(id);
      } catch (error) {
        return mapDatasetError(app, error);
      }
    },
  );

  app.get(
    '/dataset-versions/:id/preview',
    {
      schema: {
        response: {
          200: DatasetPreviewResponseSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const query = request.query as { limit?: string };
      const limit = query.limit ? Number(query.limit) : 20;
      try {
        return await app.container.datasets.previewDatasetVersion(id, limit);
      } catch (error) {
        return mapDatasetError(app, error);
      }
    },
  );

  app.delete(
    '/dataset-versions/:id',
    {
      schema: {
        response: {
          200: DatasetVersionSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await app.container.datasets.tombstoneDatasetVersion(id);
      } catch (error) {
        return mapDatasetError(app, error);
      }
    },
  );
};

function mapDatasetError(
  app: {
    httpErrors: {
      conflict: (msg: string) => Error;
      notFound: (msg: string) => Error;
      badRequest: (msg: string) => Error;
    };
  },
  error: unknown,
): never {
  if (error instanceof DatasetNotFoundError || error instanceof DatasetVersionNotFoundError) {
    throw app.httpErrors.notFound(error.message);
  }
  if (error instanceof DatasetConflictError) {
    throw app.httpErrors.conflict(error.message);
  }
  if (error instanceof DatasetValidationError || error instanceof RequestValidationError) {
    throw app.httpErrors.badRequest(error.message);
  }
  throw error;
}
