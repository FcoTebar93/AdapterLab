import type { DependencyCheck } from '@adapterlab/contracts';
import type { Sql } from 'postgres';
import type { DependencyProbe } from '../../domain/ports/dependency-probe.js';

export class PostgresHealthProbe implements DependencyProbe {
  constructor(private readonly sql: Sql) {}

  async check(): Promise<DependencyCheck> {
    const started = performance.now();
    try {
      await this.sql`SELECT 1`;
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
}
