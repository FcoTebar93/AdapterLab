import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import { JobSchema, JobStreamMessageSchema } from '../src/index.js';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '../fixtures');

describe('Phase 3 contracts', () => {
  it('validates shared job stream fixture', () => {
    const fixture = JSON.parse(
      readFileSync(join(fixturesDir, 'job-stream-message.v1.json'), 'utf8'),
    ) as unknown;
    expect(Value.Check(JobStreamMessageSchema, fixture)).toBe(true);
  });

  it('validates a queued training job payload shape', () => {
    expect(
      Value.Check(JobSchema, {
        id: '11111111-1111-1111-1111-111111111111',
        projectId: '22222222-2222-2222-2222-222222222222',
        kind: 'TRAINING',
        status: 'QUEUED',
        payload: {
          schemaVersion: 1,
          kind: 'TRAINING',
        },
        schemaVersion: 1,
        attempt: 0,
        maxAttempts: 3,
        idempotencyKey: 'demo',
        computeTargetId: null,
        workerId: null,
        heartbeatAt: null,
        leaseExpiresAt: null,
        cancelRequestedAt: null,
        startedAt: null,
        finishedAt: null,
        errorCode: null,
        errorMessage: null,
        createdAt: '2026-12-15T00:00:00.000Z',
        updatedAt: '2026-12-15T00:00:00.000Z',
      }),
    ).toBe(true);
  });
});
