import {
  JobEventListResponseSchema,
  JobListResponseSchema,
  JobSchema,
} from '@adapterlab/contracts';
import type { FastifyPluginAsync } from 'fastify';
import { RequestValidationError } from '../../lib/validate.js';
import {
  JobConflictError,
  JobNotFoundError,
  JobValidationError,
  getJob,
  listJobEvents,
  listJobs,
  requestJobCancellation,
} from './service.js';

export const jobRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/projects/:projectId/jobs',
    {
      schema: {
        response: {
          200: JobListResponseSchema,
        },
      },
    },
    async (request) => {
      const { projectId } = request.params as { projectId: string };
      try {
        return { items: await listJobs(app.drizzle, projectId) };
      } catch (error) {
        return mapJobError(app, error);
      }
    },
  );

  app.get(
    '/jobs/:id',
    {
      schema: {
        response: {
          200: JobSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await getJob(app.drizzle, id);
      } catch (error) {
        return mapJobError(app, error);
      }
    },
  );

  app.get(
    '/jobs/:id/events',
    {
      schema: {
        response: {
          200: JobEventListResponseSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const query = request.query as { after?: string; limit?: string };
      const after = query.after ? Number(query.after) : 0;
      const limit = query.limit ? Number(query.limit) : 200;
      try {
        return { items: await listJobEvents(app.drizzle, id, after, limit) };
      } catch (error) {
        return mapJobError(app, error);
      }
    },
  );

  app.get('/jobs/:id/events/stream', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      await getJob(app.drizzle, id);
    } catch (error) {
      return mapJobError(app, error);
    }

    const lastEventHeader = request.headers['last-event-id'];
    let cursor =
      typeof lastEventHeader === 'string' && lastEventHeader.trim()
        ? Number(lastEventHeader)
        : 0;
    if (!Number.isFinite(cursor) || cursor < 0) {
      cursor = 0;
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    reply.raw.write(': connected\n\n');

    let closed = false;
    const close = () => {
      closed = true;
      clearInterval(timer);
      try {
        reply.raw.end();
      } catch {
        // ignore
      }
    };

    request.raw.on('close', close);

    const push = async (): Promise<void> => {
      if (closed) return;
      try {
        const events = await listJobEvents(app.drizzle, id, cursor, 100);
        for (const event of events) {
          reply.raw.write(`id: ${event.id}\n`);
          reply.raw.write(`event: ${event.eventType}\n`);
          reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
          cursor = event.id;
        }
        const job = await getJob(app.drizzle, id);
        if (['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(job.status)) {
          reply.raw.write(`event: stream_end\n`);
          reply.raw.write(`data: ${JSON.stringify({ status: job.status })}\n\n`);
          close();
        }
      } catch (error) {
        app.log.warn({ err: error, jobId: id }, 'SSE job event poll failed');
      }
    };

    await push();
    const timer = setInterval(() => {
      void push();
    }, 750);
  });

  app.post(
    '/jobs/:id/cancel',
    {
      schema: {
        response: {
          200: JobSchema,
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      try {
        return await requestJobCancellation(app.drizzle, id);
      } catch (error) {
        return mapJobError(app, error);
      }
    },
  );
};

function mapJobError(
  app: {
    httpErrors: {
      conflict: (msg: string) => Error;
      notFound: (msg: string) => Error;
      badRequest: (msg: string) => Error;
    };
  },
  error: unknown,
): never {
  if (error instanceof JobNotFoundError) {
    throw app.httpErrors.notFound(error.message);
  }
  if (error instanceof JobConflictError) {
    throw app.httpErrors.conflict(error.message);
  }
  if (error instanceof JobValidationError || error instanceof RequestValidationError) {
    throw app.httpErrors.badRequest(error.message);
  }
  throw error;
}
