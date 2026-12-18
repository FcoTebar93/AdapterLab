import { describe, expect, it } from 'vitest';
import { aggregateHealthStatus } from '@adapterlab/contracts';
import { loadConfig } from '../src/config.js';

describe('API config', () => {
  it('loads defaults from a complete environment', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://adapterlab:adapterlab@127.0.0.1:5432/adapterlab',
      REDIS_URL: 'redis://127.0.0.1:6379/0',
    });

    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(8787);
    expect(config.corsOrigin).toBe('http://127.0.0.1:5173');
    expect(config.corsOrigins).toEqual(
      expect.arrayContaining(['http://127.0.0.1:5173', 'http://localhost:5173']),
    );
    expect(config.dataDir).toContain('.adapterlab');
    expect(config.hfToken).toBeNull();
  });

  it('fails with an actionable message when required URLs are missing', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL|REDIS_URL/);
  });
});

describe('health aggregation', () => {
  it('marks mixed dependency failures as degraded', () => {
    expect(
      aggregateHealthStatus({
        postgres: { status: 'up', latencyMs: 1, error: null },
        redis: { status: 'down', latencyMs: 0, error: 'down' },
      }),
    ).toBe('degraded');
  });
});
