import {
  CreateTrainingRunRequestSchema,
  QloraCapabilityResponseSchema,
  TrainingPresetCatalogSchema,
  TrainingRunListResponseSchema,
  TrainingRunSchema,
  type QuantizationMode,
} from '@adapterlab/contracts';
import type { FastifyPluginAsync } from 'fastify';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';
import { parseStoredHardware } from '../../application/system/compute-targets.js';
import { evaluateQloraCapability } from '../../domain/training/qlora-capability.js';
import { listPresetCatalog } from '../../domain/training/presets.js';
import {
  TrainingNotFoundError,
  TrainingValidationError,
} from '../../application/training/training-use-cases.js';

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
    '/training/qlora-capability',
    {
      schema: {
        response: {
          200: QloraCapabilityResponseSchema,
        },
      },
    },
    async (request) => {
      const query = request.query as { modelId?: string; quantizationMode?: string };
      const modelId = query.modelId?.trim();
      if (!modelId) {
        throw app.httpErrors.badRequest('modelId query parameter is required');
      }
      const quantizationMode = (query.quantizationMode === '4BIT_NF4' ? '4BIT_NF4' : 'NONE') as QuantizationMode;
      const localTarget = await app.container.computeTargets.getLocalComputeTarget();
      const hardware = localTarget ? parseStoredHardware(localTarget.capabilitiesJson) : null;
      const verdict = evaluateQloraCapability({ modelId, hardware, quantizationMode });
      return {
        quantizationMode,
        available: verdict.available,
        code: verdict.code,
        message: verdict.message,
        recommendedComputeDtype: verdict.recommendedComputeDtype,
        doubleQuant: verdict.doubleQuant,
        modelId,
      };
    },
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
        return { items: await app.container.training.listTrainingRuns(projectId) };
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
        const run = await app.container.training.createTrainingRun(projectId, body);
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
        return await app.container.training.getTrainingRun(id);
      } catch (error) {
        return mapTrainingError(app, error);
      }
    },
  );
};

function mapTrainingError(
  app: {
    httpErrors: {
      badRequest: (m: string) => Error;
      notFound: (m: string) => Error;
      conflict: (m: string) => Error;
    };
  },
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
