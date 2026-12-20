import {
  aggregateHealthStatus,
  type DependencyCheck,
  type SystemHealthResponse,
} from '@adapterlab/contracts';
import { Redis } from 'ioredis';
import type { FastifyInstance } from 'fastify';
import { getDiskStatus } from './disk.js';

async function checkPostgres(app: FastifyInstance): Promise<DependencyCheck> {
  const started = performance.now();
  try {
    await app.db`SELECT 1`;
    return {
      status: 'up',
      latencyMs: Number((performance.now() - started).toFixed(2)),
      error: null,
    };
  } catch (error) {
    return {
      status: 'down',
      latencyMs: Number((performance.now() - started).toFixed(2)),
      error: error instanceof Error ? error.message : 'Unknown PostgreSQL error',
    };
  }
}

async function checkRedis(app: FastifyInstance): Promise<DependencyCheck> {
  const started = performance.now();
  const redis = new Redis(app.config.redisUrl, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
    lazyConnect: true,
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

export async function getSystemHealth(app: FastifyInstance): Promise<SystemHealthResponse> {
  const [postgres, redis, disk] = await Promise.all([
    checkPostgres(app),
    checkRedis(app),
    getDiskStatus(app.config.dataDir, app.config.minFreeDiskMb),
  ]);
  const checks = { postgres, redis };
  const warnings = disk.warning ? [disk.message] : [];
  let status = aggregateHealthStatus(checks);
  if (status === 'ok' && disk.warning) {
    status = 'degraded';
  }
  return {
    status,
    service: 'api',
    checks,
    warnings,
  };
}
