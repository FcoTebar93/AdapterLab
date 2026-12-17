import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import {
  AgentHeartbeatRequestSchema,
  ArtifactGrantSchema,
  ComputeTargetSchema,
  RegisterRemoteAgentRequestSchema,
  RegisterRemoteAgentResponseSchema,
} from '../src/index.js';

describe('Phase 9 contracts', () => {
  it('validates remote agent registration shapes', () => {
    expect(Value.Check(RegisterRemoteAgentRequestSchema, { name: 'gpu-box' })).toBe(true);
    expect(
      Value.Check(RegisterRemoteAgentResponseSchema, {
        computeTarget: {
          id: '11111111-1111-4111-8111-111111111111',
          projectId: null,
          name: 'gpu-box',
          providerType: 'REMOTE_AGENT',
          status: 'OFFLINE',
          capabilities: {},
          tokenPrefix: 'alag_abc',
          lastHeartbeatAt: null,
          revokedAt: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        agentToken: 'alag_secret',
      }),
    ).toBe(true);
  });

  it('rejects LOCAL-only assumptions on remote targets', () => {
    expect(
      Value.Check(ComputeTargetSchema, {
        id: '11111111-1111-4111-8111-111111111111',
        projectId: null,
        name: 'x',
        providerType: 'CLOUD_VENDOR',
        status: 'AVAILABLE',
        capabilities: {},
        tokenPrefix: null,
        lastHeartbeatAt: null,
        revokedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    ).toBe(false);
  });

  it('validates heartbeat and artifact grant shapes', () => {
    expect(
      Value.Check(AgentHeartbeatRequestSchema, {
        capabilities: {
          probedAt: new Date().toISOString(),
          os: { platform: 'linux', release: '6', arch: 'x64' },
          cpu: { model: 'x', physicalCores: 8, logicalCores: 8 },
          memory: { totalMb: 16000, availableMb: 8000 },
          python: { version: '3.12.0', executable: '/usr/bin/python' },
          torch: { available: true, version: '2.5.0', cudaBuild: '12.1' },
          cuda: {
            available: true,
            deviceCount: 0,
            reasonUnavailable: null,
            devices: [],
          },
        },
        status: 'AVAILABLE',
      }),
    ).toBe(true);

    expect(
      Value.Check(ArtifactGrantSchema, {
        id: '11111111-1111-4111-8111-111111111111',
        jobId: '22222222-2222-4222-8222-222222222222',
        storageKey: 'projects/p/datasets/d/train.jsonl',
        direction: 'DOWNLOAD',
        expiresAt: new Date().toISOString(),
        transferUrl: 'http://127.0.0.1:8787/api/v1/agent/artifacts/transfer/altr_x',
        transferToken: 'altr_x',
        expectedChecksumSha256: null,
        maxBytes: null,
      }),
    ).toBe(true);
  });
});
