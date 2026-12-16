import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import { TrainingJobSpecSchema, TrainingRunConfigSchema } from '../src/index.js';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '../fixtures');

describe('Phase 4 contracts', () => {
  it('validates shared TrainingJobSpec fixture', () => {
    const fixture = JSON.parse(
      readFileSync(join(fixturesDir, 'training-job-spec.v1.json'), 'utf8'),
    ) as unknown;
    expect(Value.Check(TrainingJobSpecSchema, fixture)).toBe(true);
  });

  it('rejects trust_remote_code true in job spec', () => {
    const fixture = JSON.parse(
      readFileSync(join(fixturesDir, 'training-job-spec.v1.json'), 'utf8'),
    ) as Record<string, unknown>;
    const baseModel = fixture.baseModel as Record<string, unknown>;
    baseModel.trustRemoteCode = true;
    expect(Value.Check(TrainingJobSpecSchema, fixture)).toBe(false);
  });

  it('accepts a resolved QUICK config snapshot', () => {
    expect(
      Value.Check(TrainingRunConfigSchema, {
        schemaVersion: 1,
        trainingMethod: 'SFT',
        adapterMethod: 'LORA',
        quantizationMode: 'NONE',
        preset: 'QUICK',
        seed: 7,
        adapterName: 'demo',
        adapter: {
          method: 'LORA',
          rank: 8,
          alpha: 16,
          dropout: 0.05,
          targetModules: ['q_proj', 'v_proj'],
          bias: 'none',
          modulesToSave: [],
        },
        quantization: { mode: 'NONE', computeDtype: null, doubleQuant: null },
        optimization: {
          learningRate: 0.0002,
          epochs: 1,
          perDeviceTrainBatchSize: 1,
          gradientAccumulationSteps: 1,
          maxSeqLength: 128,
          warmupRatio: 0,
          weightDecay: 0,
          lrSchedulerType: 'constant',
          gradientCheckpointing: false,
          loggingSteps: 1,
          evalSteps: null,
          saveSteps: null,
          maxSteps: 2,
        },
      }),
    ).toBe(true);
  });
});
