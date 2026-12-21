import {
  aggregateHealthStatus,
  type SystemHealthResponse,
} from '@adapterlab/contracts';
import type { DependencyProbe } from '../../domain/ports/dependency-probe.js';
import type { DiskProbe } from '../../domain/ports/disk-probe.js';

export class HealthUseCases {
  constructor(
    private readonly postgres: DependencyProbe,
    private readonly redis: DependencyProbe,
    private readonly disk: DiskProbe,
  ) {}

  async getSystemHealth(): Promise<SystemHealthResponse> {
    const [postgres, redis, disk] = await Promise.all([
      this.postgres.check(),
      this.redis.check(),
      this.disk.getStatus(),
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
}
