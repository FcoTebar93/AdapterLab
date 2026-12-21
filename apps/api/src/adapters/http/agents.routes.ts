import {
  AgentClaimJobResponseSchema,
  AgentEvaluationRunUpdateSchema,
  AgentHeartbeatRequestSchema,
  AgentHeartbeatResponseSchema,
  AgentJobEventRequestSchema,
  AgentJobStatusUpdateSchema,
  AgentMetricRequestSchema,
  AgentRegisterAdapterRequestSchema,
  AgentRegisterAdapterResponseSchema,
  AgentRegisterEvaluationReportRequestSchema,
  AgentRegisterEvaluationReportResponseSchema,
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
import type { ComputeTargetRecord } from '../../domain/compute/compute-target-record.js';
import {
  AgentAuthError,
  AgentValidationError,
} from '../../application/agents/agent-use-cases.js';

async function requireAgent(request: FastifyRequest): Promise<ComputeTargetRecord> {
  return request.server.container.agents.authenticateAgent(request.headers.authorization);
}

export const agentRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/compute-targets',
    {
      schema: {
        response: { 200: ComputeTargetListResponseSchema },
      },
    },
    async () => ({ items: await app.container.agents.listComputeTargets() }),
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
        const result = await app.container.agents.registerRemoteAgent(body);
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
        return await app.container.agents.revokeRemoteAgent(id);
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
        return await app.container.agents.agentHeartbeat(agent, body, 60);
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
        const job = await app.container.agents.claimNextAgentJob(agent, 60);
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
        const job = await app.container.agents.updateAgentJobStatus(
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
      await app.container.agents.appendAgentJobEvent(agent, id, body.eventType, body.payload);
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
      await app.container.agents.appendAgentMetric(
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

  app.post('/agent/evaluation-runs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const agent = await requireAgent(request);
      const body = parseWithSchema(AgentEvaluationRunUpdateSchema, request.body);
      await app.container.agents.updateAgentEvaluationRun(agent, id, body);
      return reply.code(204).send();
    } catch (error) {
      return mapAgentError(app, error);
    }
  });

  app.post(
    '/agent/evaluations/register-report',
    {
      schema: {
        response: { 201: AgentRegisterEvaluationReportResponseSchema },
      },
    },
    async (request, reply) => {
      try {
        const agent = await requireAgent(request);
        const body = parseWithSchema(AgentRegisterEvaluationReportRequestSchema, request.body);
        const result = await app.container.agents.registerEvaluationReportFromAgent(agent, body);
        return reply.code(201).send(result);
      } catch (error) {
        return mapAgentError(app, error);
      }
    },
  );

  app.post('/agent/training-runs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const agent = await requireAgent(request);
      const body = parseWithSchema(AgentTrainingRunUpdateSchema, request.body);
      await app.container.agents.updateAgentTrainingRun(agent, id, body);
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
        const grant = await app.container.agents.createArtifactGrant(agent, baseUrl, body);
        return reply.code(201).send(grant);
      } catch (error) {
        return mapAgentError(app, error);
      }
    },
  );

  app.get('/agent/artifacts/transfer/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    try {
      const { stream, storageKey, sizeBytes } = await app.container.agents.downloadViaGrant(token);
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
      const result = await app.container.agents.uploadViaGrant(token, request.raw);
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
        const result = await app.container.agents.registerAdapterFromAgent(agent, body);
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
