import { Redis } from 'ioredis';
import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';

declare module 'fastify' {
  interface FastifyInstance {
    redis: Redis;
  }
}

const REDIS_LAZY_CONNECT = true;

async function redisPlugin(app: FastifyInstance): Promise<void> {
  const redis = new Redis(app.config.redisUrl, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
    lazyConnect: REDIS_LAZY_CONNECT,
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
