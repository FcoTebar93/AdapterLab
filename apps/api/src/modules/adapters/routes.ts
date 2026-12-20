import {
  AdapterExportResultSchema,
  AdapterListResponseSchema,
  AdapterSchema,
  AdapterVersionListResponseSchema,
  AdapterVersionSchema,
  type AdapterExportFormat,
} from '@adapterlab/contracts';
import type { FastifyPluginAsync } from 'fastify';
import {
  AdapterNotFoundError,
  AdapterValidationError,
  AdapterVersionNotFoundError,
  exportAdapterVersion,
  getAdapter,
  getAdapterVersion,
  listAdapterVersions,
  listAdapters,
  tombstoneAdapterVersion,
} from './service.js';

export const adapterRoutes: FastifyPluginAsync = async (app) => {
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
        return { items: await listAdapters(app.drizzle, projectId) };
      } catch (error) {
        return mapAdapterError(app, error);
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
        return await getAdapter(app.drizzle, id);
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
        return { items: await listAdapterVersions(app.drizzle, id) };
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
        return await getAdapterVersion(app.drizzle, id);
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
      const { result, zipBuffer } = await exportAdapterVersion(
        app.drizzle,
        app.config.dataDir,
        app.container.storage,
        id,
        format,
      );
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
        const { result } = await exportAdapterVersion(
          app.drizzle,
          app.config.dataDir,
          app.container.storage,
          id,
          format,
        );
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
        return await tombstoneAdapterVersion(app.drizzle, id);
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
  if (error instanceof AdapterValidationError) {
    throw app.httpErrors.badRequest(error.message);
  }
  if (error instanceof AdapterNotFoundError || error instanceof AdapterVersionNotFoundError) {
    throw app.httpErrors.notFound(error.message);
  }
  throw error;
}
