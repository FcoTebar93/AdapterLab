import type { DependencyCheck } from '@adapterlab/contracts';
import { Redis } from 'ioredis';
import type { DependencyProbe } from '../../domain/ports/dependency-probe.js';

const REDIS_LAZY_CONNECT = true;

export class RedisHealthProbe implements DependencyProbe {
  constructor(private readonly redisUrl: string) {}

  async check(): Promise<DependencyCheck> {
    const started = performance.now();
    const redis = new Redis(this.redisUrl, {
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      lazyConnect: REDIS_LAZY_CONNECT,
      connectTimeout: 2000,
      retryStrategy: () => null,
    });

    try {
      await redis.connect();
      const result = await redis.ping();
      if (result !== 'PONG') {
        throw new Error(`Unexpected Redis PING response: ${result}`);
      }
      return {
        status: 'up',
        latencyMs: Number((performance.now() - started).toFixed(2)),
        error: null,
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Number((performance.now() - started).toFixed(2)),
        error: error instanceof Error ? error.message : 'Unknown Redis error',
      };
    } finally {
      redis.disconnect();
    }
  }
}
