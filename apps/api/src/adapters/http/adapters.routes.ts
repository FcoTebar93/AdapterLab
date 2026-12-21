import {
  AdapterExportResultSchema,
  AdapterListResponseSchema,
  AdapterSchema,
  AdapterVersionListResponseSchema,
  AdapterVersionSchema,
  ImportAdapterRequestFieldsSchema,
  type AdapterExportFormat,
} from '@adapterlab/contracts';
import multipart from '@fastify/multipart';
import type { FastifyPluginAsync } from 'fastify';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';
import { cleanupAdapterStaging, stageAdapterZipUpload } from './adapter-upload.js';
import {
  AdapterNotFoundError,
  AdapterValidationError,
  AdapterVersionNotFoundError,
} from '../../application/adapters/adapter-use-cases.js';

export const adapterRoutes: FastifyPluginAsync = async (app) => {
  await app.register(multipart, {
    limits: {
      files: 1,
      fileSize: app.config.maxUploadBytes,
    },
  });

  app.get(
    '/projects/:projectId/adapters',
    {
      schema: {
        response: {
          200: AdapterListResponseSchema,
        },
      },
    },
    async (request) => {
      const { projectId } = request.params as { projectId: string };
      try {
        return { items: await app.container.adapters.listAdapters(projectId) };
      } catch (error) {
        return mapAdapterError(app, error);
      }
    },
  );

  app.post(
    '/projects/:projectId/adapters/import',
    {
      schema: {
        response: {
          201: AdapterVersionSchema,
        },
      },
    },
    async (request, reply) => {
      const { projectId } = request.params as { projectId: string };
      let stagingPath: string | null = null;
      try {
        const staged = await stageAdapterZipUpload({
          parts: request.parts(),
          storage: app.container.storage,
          maxUploadBytes: app.config.maxUploadBytes,
        });
        stagingPath = staged.stagingPath;
        const fields = parseWithSchema(ImportAdapterRequestFieldsSchema, {
          adapterName: staged.fields.adapterName,
          baseModelId: staged.fields.baseModelId,
          description: staged.fields.description || null,
        });
        const version = await app.container.adapters.importAdapterVersion(projectId, {
          adapterName: fields.adapterName,
          baseModelId: fields.baseModelId,
          description: fields.description ?? null,
          zipBytes: staged.zipBytes,
          maxUncompressedBytes: app.config.maxUploadBytes,
        });
        return reply.code(201).send(version);
      } catch (error) {
        return mapAdapterError(app, error);
      } finally {
        if (stagingPath) {
          await cleanupAdapterStaging(stagingPath);
        }
      }
    },
  );

  app.get(
    '/adapters/:id',
    {
      schema: {
        response: {
          200: AdapterSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await app.container.adapters.getAdapter(id);
      } catch (error) {
        return mapAdapterError(app, error);
      }
    },
  );

  app.get(
    '/adapters/:id/versions',
    {
      schema: {
        response: {
          200: AdapterVersionListResponseSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return { items: await app.container.adapters.listAdapterVersions(id) };
      } catch (error) {
        return mapAdapterError(app, error);
      }
    },
  );

  app.get(
    '/adapter-versions/:id',
    {
      schema: {
        response: {
          200: AdapterVersionSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await app.container.adapters.getAdapterVersion(id);
      } catch (error) {
        return mapAdapterError(app, error);
      }
    },
  );

  app.get('/adapter-versions/:id/export', async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = request.query as { format?: string };
    const format = (query.format?.toUpperCase() === 'FOLDER' ? 'FOLDER' : 'ZIP') as AdapterExportFormat;
    try {
      const { result, zipBuffer } = await app.container.adapters.exportAdapterVersion(id, format);
      if (format === 'ZIP' && zipBuffer) {
        reply.header('Content-Type', result.contentType);
        reply.header('Content-Disposition', `attachment; filename="${result.filename}"`);
        reply.header('X-AdapterLab-Checksum-SHA256', result.checksumSha256);
        reply.header('X-AdapterLab-Content-Fingerprint', result.contentFingerprint);
        reply.header('X-AdapterLab-Export-Meta', JSON.stringify(result));
        return reply.send(zipBuffer);
      }
      return result;
    } catch (error) {
      return mapAdapterError(app, error);
    }
  });

  app.get(
    '/adapter-versions/:id/export/meta',
    {
      schema: {
        response: {
          200: AdapterExportResultSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const query = request.query as { format?: string };
      const format = (query.format?.toUpperCase() === 'FOLDER' ? 'FOLDER' : 'ZIP') as AdapterExportFormat;
      try {
        const { result } = await app.container.adapters.exportAdapterVersion(id, format);
        return result;
      } catch (error) {
        return mapAdapterError(app, error);
      }
    },
  );

  app.delete(
    '/adapter-versions/:id',
    {
      schema: {
        response: {
          200: AdapterVersionSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await app.container.adapters.tombstoneAdapterVersion(id);
      } catch (error) {
        return mapAdapterError(app, error);
      }
    },
  );
};

function mapAdapterError(
  app: {
    httpErrors: {
      badRequest: (m: string) => Error;
      notFound: (m: string) => Error;
    };
  },
  error: unknown,
): never {
  if (error instanceof RequestValidationError || error instanceof AdapterValidationError) {
    throw app.httpErrors.badRequest(error.message);
  }
  if (error instanceof AdapterNotFoundError || error instanceof AdapterVersionNotFoundError) {
    throw app.httpErrors.notFound(error.message);
  }
  throw error;
}
