import {
  AgentClaimJobResponseSchema,
  AgentHeartbeatRequestSchema,
  AgentHeartbeatResponseSchema,
  AgentJobEventRequestSchema,
  AgentJobStatusUpdateSchema,
  AgentMetricRequestSchema,
  AgentRegisterAdapterRequestSchema,
  AgentRegisterAdapterResponseSchema,
  AgentTrainingRunUpdateSchema,
  ArtifactGrantSchema,
  ComputeTargetListResponseSchema,
  ComputeTargetSchema,
  CreateArtifactGrantRequestSchema,
  RegisterRemoteAgentRequestSchema,
  RegisterRemoteAgentResponseSchema,
} from '@adapterlab/contracts';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { RequestValidationError, parseWithSchema } from '../../lib/validate.js';
import type { ComputeTargetRow } from '../../db/schema/index.js';
import {
  AgentAuthError,
  AgentValidationError,
  agentHeartbeat,
  appendAgentJobEvent,
  appendAgentMetric,
  authenticateAgent,
  claimNextAgentJob,
  createArtifactGrant,
  downloadViaGrant,
  listComputeTargets,
  registerAdapterFromAgent,
  registerRemoteAgent,
  revokeRemoteAgent,
  updateAgentJobStatus,
  updateAgentTrainingRun,
  uploadViaGrant,
} from './service.js';

async function requireAgent(request: FastifyRequest): Promise<ComputeTargetRow> {
  return authenticateAgent(request.server.drizzle, request.headers.authorization);
}

export const agentRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/compute-targets',
    {
      schema: {
        response: { 200: ComputeTargetListResponseSchema },
      },
    },
    async () => ({ items: await listComputeTargets(app.drizzle) }),
  );

  app.post(
    '/compute-targets/remote',
    {
      schema: {
        response: { 201: RegisterRemoteAgentResponseSchema },
      },
    },
    async (request, reply) => {
      try {
        const body = parseWithSchema(RegisterRemoteAgentRequestSchema, request.body);
        const result = await registerRemoteAgent(app.drizzle, body);
        return reply.code(201).send(result);
      } catch (error) {
        return mapAgentError(app, error);
      }
    },
  );

  app.post(
    '/compute-targets/:id/revoke',
    {
      schema: {
        response: { 200: ComputeTargetSchema },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await revokeRemoteAgent(app.drizzle, id);
      } catch (error) {
        return mapAgentError(app, error);
      }
    },
  );

  app.post(
    '/agent/heartbeat',
    {
      schema: {
        response: { 200: AgentHeartbeatResponseSchema },
      },
    },
    async (request) => {
      try {
        const agent = await requireAgent(request);
        const body = parseWithSchema(AgentHeartbeatRequestSchema, request.body);
        return await agentHeartbeat(app.drizzle, agent, body, 60);
      } catch (error) {
        return mapAgentError(app, error);
      }
    },
  );

  app.post(
    '/agent/jobs/claim',
    {
      schema: {
        response: { 200: AgentClaimJobResponseSchema },
      },
    },
    async (request) => {
      try {
        const agent = await requireAgent(request);
        const job = await claimNextAgentJob(app.drizzle, agent, 60);
        return { job };
      } catch (error) {
        return mapAgentError(app, error);
      }
    },
  );

  app.post(
    '/agent/jobs/:id/status',
    {
      schema: {
        response: { 200: AgentClaimJobResponseSchema },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        const agent = await requireAgent(request);
        const body = parseWithSchema(AgentJobStatusUpdateSchema, request.body);
        const job = await updateAgentJobStatus(
          app.drizzle,
          agent,
          id,
          body.status,
          body.errorCode,
          body.errorMessage,
        );
        return { job };
      } catch (error) {
        return mapAgentError(app, error);
      }
    },
  );

  app.post('/agent/jobs/:id/events', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const agent = await requireAgent(request);
      const body = parseWithSchema(AgentJobEventRequestSchema, request.body);
      await appendAgentJobEvent(app.drizzle, agent, id, body.eventType, body.payload);
      return reply.code(204).send();
    } catch (error) {
      return mapAgentError(app, error);
    }
  });

  app.post('/agent/jobs/:id/metrics', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const agent = await requireAgent(request);
      const body = parseWithSchema(AgentMetricRequestSchema, request.body);
      await appendAgentMetric(
        app.drizzle,
        agent,
        id,
        body.metricName,
        body.metricValue,
        body.step,
        body.epoch,
      );
      return reply.code(204).send();
    } catch (error) {
      return mapAgentError(app, error);
    }
  });

  app.post('/agent/training-runs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const agent = await requireAgent(request);
      const body = parseWithSchema(AgentTrainingRunUpdateSchema, request.body);
      await updateAgentTrainingRun(app.drizzle, agent, id, body);
      return reply.code(204).send();
    } catch (error) {
      return mapAgentError(app, error);
    }
  });

  app.post(
    '/agent/artifacts/grants',
    {
      schema: {
        response: { 201: ArtifactGrantSchema },
      },
    },
    async (request, reply) => {
      try {
        const agent = await requireAgent(request);
        const body = parseWithSchema(CreateArtifactGrantRequestSchema, request.body);
        const baseUrl = `${request.protocol}://${request.headers.host ?? '127.0.0.1:8787'}`;
        const grant = await createArtifactGrant(app.drizzle, agent, baseUrl, body);
        return reply.code(201).send(grant);
      } catch (error) {
        return mapAgentError(app, error);
      }
    },
  );

  app.get('/agent/artifacts/transfer/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    try {
      const { stream, storageKey, sizeBytes } = await downloadViaGrant(
        app.drizzle,
        app.container.storage,
        token,
      );
      reply.header('Content-Type', 'application/octet-stream');
      reply.header('Content-Length', String(sizeBytes));
      reply.header('X-AdapterLab-Storage-Key', storageKey);
      return reply.send(stream);
    } catch (error) {
      return mapAgentError(app, error);
    }
  });

  app.put('/agent/artifacts/transfer/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    try {
      const result = await uploadViaGrant(
        app.drizzle,
        app.container.storage,
        token,
        request.raw,
      );
      return reply.send(result);
    } catch (error) {
      return mapAgentError(app, error);
    }
  });

  app.post(
    '/agent/adapters/register',
    {
      schema: {
        response: { 201: AgentRegisterAdapterResponseSchema },
      },
    },
    async (request, reply) => {
      try {
        const agent = await requireAgent(request);
        const body = parseWithSchema(AgentRegisterAdapterRequestSchema, request.body);
        const result = await registerAdapterFromAgent(
          app.drizzle,
          agent,
          app.container.storage,
          body,
        );
        return reply.code(201).send(result);
      } catch (error) {
        return mapAgentError(app, error);
      }
    },
  );
};

function mapAgentError(
  app: {
    httpErrors: {
      badRequest: (m: string) => Error;
      unauthorized: (m: string) => Error;
      forbidden: (m: string) => Error;
    };
  },
  error: unknown,
): never {
  if (error instanceof RequestValidationError || error instanceof AgentValidationError) {
    throw app.httpErrors.badRequest(error.message);
  }
  if (error instanceof AgentAuthError) {
    throw app.httpErrors.unauthorized(error.message);
  }
  throw error;
}
