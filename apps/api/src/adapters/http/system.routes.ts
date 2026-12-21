import {
  CleanupRequestSchema,
  CleanupResultSchema,
  DiskStatusSchema,
  LocalHeartbeatRequestSchema,
  LocalHeartbeatResponseSchema,
  SystemCapabilitiesResponseSchema,
  SystemHealthResponseSchema,
} from '@adapterlab/contracts';
import type { FastifyPluginAsync } from 'fastify';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';

export const systemRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/system/health',
    {
      schema: {
        response: {
          200: SystemHealthResponseSchema,
        },
      },
    },
    async () => app.container.health.getSystemHealth(),
  );

  app.get(
    '/system/disk',
    {
      schema: {
        response: {
          200: DiskStatusSchema,
        },
      },
    },
    async () => app.container.disk.getStatus(),
  );

  app.post(
    '/system/maintenance/cleanup',
    {
      schema: {
        response: {
          200: CleanupResultSchema,
        },
      },
    },
    async (request) => {
      try {
        const body = parseWithSchema(CleanupRequestSchema, request.body ?? {});
        return await app.container.maintenance.runMaintenanceCleanup(body);
      } catch (error) {
        if (error instanceof RequestValidationError) {
          throw app.httpErrors.badRequest(error.message);
        }
        throw error;
      }
    },
  );

  app.get(
    '/system/capabilities',
    {
      schema: {
        response: {
          200: SystemCapabilitiesResponseSchema,
        },
      },
    },
    async () => app.container.capabilities.getSystemCapabilities(),
  );

  app.post(
    '/system/compute-targets/local/heartbeat',
    {
      schema: {
        response: {
          200: LocalHeartbeatResponseSchema,
        },
      },
    },
    async (request) => {
      try {
        const body = parseWithSchema(LocalHeartbeatRequestSchema, request.body);
        return await app.container.computeTargets.applyLocalHeartbeat(body);
      } catch (error) {
        if (error instanceof RequestValidationError) {
          throw app.httpErrors.badRequest(error.message);
        }
        throw error;
      }
    },
  );
};
