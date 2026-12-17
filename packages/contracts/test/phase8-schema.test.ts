import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import {
  CreateDeploymentRequestSchema,
  DeploymentChatRequestSchema,
  DeploymentSchema,
  DeploymentStartJobSpecSchema,
} from '../src/index.js';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '../fixtures');

describe('Phase 8 contracts', () => {
  it('validates shared DeploymentStartJobSpec fixture', () => {
    const fixture = JSON.parse(
      readFileSync(join(fixturesDir, 'deployment-start-job-spec.v1.json'), 'utf8'),
    ) as unknown;
    expect(Value.Check(DeploymentStartJobSpecSchema, fixture)).toBe(true);
  });

  it('rejects non-loopback host in config', () => {
    const fixture = JSON.parse(
      readFileSync(join(fixturesDir, 'deployment-start-job-spec.v1.json'), 'utf8'),
    ) as { config: { host: string } };
    fixture.config.host = '0.0.0.0';
    expect(Value.Check(DeploymentStartJobSpecSchema, fixture)).toBe(false);
  });

  it('validates create and chat request shapes', () => {
    expect(
      Value.Check(CreateDeploymentRequestSchema, {
        adapterVersionId: '66666666-6666-4666-8666-666666666666',
      }),
    ).toBe(true);
    expect(
      Value.Check(DeploymentChatRequestSchema, {
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).toBe(true);
  });

  it('requires endpointUrl nullable on deployment', () => {
    expect(
      Value.Check(DeploymentSchema, {
        id: '33333333-3333-4333-8333-333333333333',
        projectId: '22222222-2222-4222-8222-222222222222',
        adapterVersionId: '66666666-6666-4666-8666-666666666666',
        runtime: 'TRANSFORMERS_PEFT',
        status: 'RUNNING',
        host: '127.0.0.1',
        port: 18080,
        processId: 1234,
        endpointUrl: 'http://127.0.0.1:18080',
        config: {
          schemaVersion: 1,
          runtime: 'TRANSFORMERS_PEFT',
          host: '127.0.0.1',
          maxNewTokens: 128,
          temperature: 0.7,
          topP: 0.9,
          dtype: 'auto',
          trustRemoteCode: false,
        },
        health: null,
        startJobId: null,
        stopJobId: null,
        startedAt: null,
        stoppedAt: null,
        failureCode: null,
        failureMessage: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    ).toBe(true);
  });
});
