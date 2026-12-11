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
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';
import { LocalFilesystemArtifactStorage } from '../../storage/artifact-storage.js';
import {
  DatasetConflictError,
  DatasetNotFoundError,
  DatasetValidationError,
  DatasetVersionNotFoundError,
  createDataset,
  createDatasetVersion,
  getDataset,
  getDatasetVersion,
  listDatasetVersions,
  listDatasets,
  previewDatasetVersion,
  softDeleteDataset,
  tombstoneDatasetVersion,
  updateDataset,
} from './service.js';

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
        return { items: await listDatasets(app.drizzle, projectId) };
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
        const dataset = await createDataset(app.drizzle, projectId, body);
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
        return await getDataset(app.drizzle, id);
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
        return await updateDataset(app.drizzle, id, body);
      } catch (error) {
        return mapDatasetError(app, error);
      }
    },
  );

  app.delete('/datasets/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      await softDeleteDataset(app.drizzle, id);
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
        return { items: await listDatasetVersions(app.drizzle, id) };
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
      const storage = new LocalFilesystemArtifactStorage(app.config.dataDir);
      const stagingPaths: string[] = [];

      try {
        const parts = request.parts();
        let trainPath: string | null = null;
        let trainFilename = 'train.jsonl';
        let validationPath: string | null = null;
        let validationFilename: string | null = null;
        const fields: Record<string, string> = {};

        for await (const part of parts) {
          if (part.type === 'file') {
            const dest = await storage.createStagingPath('uploads');
            stagingPaths.push(dest);
            await mkdir(dirname(dest), { recursive: true });
            await pipeline(part.file, createWriteStream(dest));
            if (part.file.truncated) {
              throw new DatasetValidationError(
                `Upload exceeds maximum size of ${app.config.maxUploadBytes} bytes`,
              );
            }
            if (part.fieldname === 'file' || part.fieldname === 'train') {
              trainPath = dest;
              trainFilename = part.filename || trainFilename;
            } else if (part.fieldname === 'validationFile' || part.fieldname === 'validation') {
              validationPath = dest;
              validationFilename = part.filename || 'validation.jsonl';
            } else {
              throw new DatasetValidationError(`Unexpected file field: ${part.fieldname}`);
            }
          } else {
            fields[part.fieldname] = String(part.value);
          }
        }

        if (!trainPath) {
          throw new DatasetValidationError('Multipart field "file" (train JSONL) is required');
        }

        const options = parseWithSchema(CreateDatasetVersionRequestSchema, {
          schemaType: fields.schemaType,
          splitMode: fields.splitMode || undefined,
          validationRatio:
            fields.validationRatio !== undefined && fields.validationRatio !== ''
              ? Number(fields.validationRatio)
              : undefined,
          seed:
            fields.seed !== undefined && fields.seed !== '' ? Number(fields.seed) : undefined,
        });

        const version = await createDatasetVersion(app.drizzle, app.config.dataDir, id, {
          trainPath,
          trainFilename,
          validationPath,
          validationFilename,
          options,
          maxRows: app.config.maxDatasetRows,
        });

        return reply.code(201).send(version);
      } catch (error) {
        return mapDatasetError(app, error);
      } finally {
        await Promise.all(stagingPaths.map((path) => rm(path, { force: true })));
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
        return await getDatasetVersion(app.drizzle, id);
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
        return await previewDatasetVersion(app.drizzle, app.config.dataDir, id, limit);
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
        return await tombstoneDatasetVersion(app.drizzle, app.config.dataDir, id);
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
