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
import { getSystemCapabilities } from './capabilities.js';
import { applyLocalHeartbeat } from './compute-targets.js';
import { getDiskStatus } from './disk.js';
import { getSystemHealth } from './health.js';
import { runMaintenanceCleanup } from './maintenance.js';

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
    async () => getSystemHealth(app),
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
    async () => getDiskStatus(app.config.dataDir, app.config.minFreeDiskMb),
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
        return await runMaintenanceCleanup(app.drizzle, app.config, body);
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
    async () => getSystemCapabilities(app.drizzle),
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
        return await applyLocalHeartbeat(app.drizzle, body);
      } catch (error) {
        if (error instanceof RequestValidationError) {
          throw app.httpErrors.badRequest(error.message);
        }
        throw error;
      }
    },
  );
};
