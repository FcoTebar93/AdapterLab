import { Value } from '@sinclair/typebox/value';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  SystemHealthResponseSchema,
  aggregateHealthStatus,
  type SystemHealthResponse,
} from '../src/index.js';

const fixturePath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/system-health.ok.json',
);

describe('SystemHealthResponseSchema', () => {
  it('validates the ok fixture', () => {
    const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as SystemHealthResponse;
    expect(Value.Check(SystemHealthResponseSchema, fixture)).toBe(true);
  });

  it('aggregates dependency status correctly', () => {
    expect(
      aggregateHealthStatus({
        postgres: { status: 'up', latencyMs: 1, error: null },
        redis: { status: 'up', latencyMs: 1, error: null },
      }),
    ).toBe('ok');

    expect(
      aggregateHealthStatus({
        postgres: { status: 'up', latencyMs: 1, error: null },
        redis: { status: 'down', latencyMs: 0, error: 'connection refused' },
      }),
    ).toBe('degraded');

    expect(
      aggregateHealthStatus({
        postgres: { status: 'down', latencyMs: 0, error: 'timeout' },
        redis: { status: 'down', latencyMs: 0, error: 'timeout' },
      }),
    ).toBe('error');
  });
});
