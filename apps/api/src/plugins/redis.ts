import { Redis } from 'ioredis';
import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';

declare module 'fastify' {
  interface FastifyInstance {
    redis: Redis;
  }
}

async function redisPlugin(app: FastifyInstance): Promise<void> {
  // Lazy connect so the API process can start even when Redis is temporarily down.
  // GET /system/health reports dependency status honestly.
  const redis = new Redis(app.config.redisUrl, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy: () => null,
  });

  redis.on('error', (error: Error) => {
    app.log.warn({ err: error }, 'Redis client error');
  });

  app.decorate('redis', redis);

  app.addHook('onClose', async () => {
    try {
      if (redis.status === 'ready' || redis.status === 'connecting') {
        await redis.quit();
      } else {
        redis.disconnect();
      }
    } catch {
      redis.disconnect();
    }
  });
}

export default fp(redisPlugin, {
  name: 'redis',
  dependencies: ['config'],
});
