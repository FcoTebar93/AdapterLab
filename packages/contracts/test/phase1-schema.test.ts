import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import {
  ProjectSchema,
  ResolveModelResponseSchema,
  SystemCapabilitiesResponseSchema,
} from '../src/index.js';

describe('Phase 1 contracts', () => {
  it('validates a project payload', () => {
    expect(
      Value.Check(ProjectSchema, {
        id: '11111111-1111-1111-1111-111111111111',
        name: 'demo',
        description: null,
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
      }),
    ).toBe(true);
  });

  it('validates capabilities and resolve responses', () => {
    expect(
      Value.Check(SystemCapabilitiesResponseSchema, {
        hardware: null,
        computeTarget: null,
        engines: [],
        notes: ['No heartbeat yet'],
      }),
    ).toBe(true);

    expect(
      Value.Check(ResolveModelResponseSchema, {
        downloadedWeights: false,
        model: {
          id: '11111111-1111-1111-1111-111111111111',
          provider: 'HUGGING_FACE',
          modelId: 'Qwen/Qwen2.5-0.5B-Instruct',
          revision: 'abc123',
          requestedRevision: 'main',
          architecture: 'Qwen2ForCausalLM',
          taskType: 'CAUSAL_LM',
          parameterCount: null,
          license: 'apache-2.0',
          gated: false,
          capabilities: { lora: true },
          modelCard: {},
          supportStatus: 'SUPPORTED',
          supportNotes: 'ok',
          createdAt: '2026-12-11T00:00:00.000Z',
          lastResolvedAt: '2026-12-11T00:00:00.000Z',
        },
      }),
    ).toBe(true);
  });
});
