import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import { QloraCapabilityResponseSchema, TrainingJobSpecSchema } from '../src/index.js';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '../fixtures');

describe('Phase 5 contracts', () => {
  it('validates shared QLoRA TrainingJobSpec fixture', () => {
    const fixture = JSON.parse(
      readFileSync(join(fixturesDir, 'training-job-spec-qlora.v1.json'), 'utf8'),
    ) as unknown;
    expect(Value.Check(TrainingJobSpecSchema, fixture)).toBe(true);
  });

  it('keeps adapter method LORA when quantization is 4BIT_NF4', () => {
    const fixture = JSON.parse(
      readFileSync(join(fixturesDir, 'training-job-spec-qlora.v1.json'), 'utf8'),
    ) as { config: { adapterMethod: string; quantizationMode: string } };
    expect(fixture.config.adapterMethod).toBe('LORA');
    expect(fixture.config.quantizationMode).toBe('4BIT_NF4');
  });

  it('validates QLoRA capability response shape', () => {
    expect(
      Value.Check(QloraCapabilityResponseSchema, {
        quantizationMode: '4BIT_NF4',
        available: false,
        code: 'CUDA_REQUIRED',
        message: 'CUDA required',
        recommendedComputeDtype: null,
        doubleQuant: false,
        modelId: 'Qwen/Qwen2.5-0.5B-Instruct',
      }),
    ).toBe(true);
  });
});
