import { describe, expect, it } from 'vitest';
import type { HardwareCapabilities } from '@adapterlab/contracts';
import { evaluateQloraCapability } from '../src/modules/training/qlora-capability.js';

function hardware(overrides: Partial<HardwareCapabilities> = {}): HardwareCapabilities {
  return {
    os: { platform: 'Windows', release: '10', arch: 'x64' },
    cpu: { model: 'test', physicalCores: 4, logicalCores: 8 },
    memory: { totalMb: 16000, availableMb: 8000 },
    python: { version: '3.12.0', executable: 'python' },
    torch: { available: true, version: '2.5.0', cudaBuild: '12.1' },
    cuda: {
      available: true,
      deviceCount: 1,
      reasonUnavailable: null,
      devices: [{ index: 0, name: 'RTX', totalMemoryMb: 8192, computeCapability: '8.6' }],
    },
    probedAt: '2026-12-17T00:00:00.000Z',
    ...overrides,
  };
}

describe('QLoRA capability matrix', () => {
  it('allows NONE without hardware', () => {
    const result = evaluateQloraCapability({
      modelId: 'Qwen/Qwen2.5-0.5B-Instruct',
      hardware: null,
      quantizationMode: 'NONE',
    });
    expect(result.available).toBe(true);
    expect(result.code).toBe('OK');
  });

  it('rejects QLoRA without CUDA', () => {
    const result = evaluateQloraCapability({
      modelId: 'Qwen/Qwen2.5-0.5B-Instruct',
      hardware: hardware({
        cuda: {
          available: false,
          deviceCount: 0,
          reasonUnavailable: 'no GPU',
          devices: [],
        },
      }),
      quantizationMode: '4BIT_NF4',
    });
    expect(result.available).toBe(false);
    expect(result.code).toBe('CUDA_REQUIRED');
  });

  it('rejects QLoRA for tiny-random registry entry', () => {
    const result = evaluateQloraCapability({
      modelId: 'HuggingFaceH4/tiny-random-LlamaForCausalLM',
      hardware: hardware(),
      quantizationMode: '4BIT_NF4',
    });
    expect(result.available).toBe(false);
    expect(result.code).toBe('MODEL_UNSUPPORTED');
  });

  it('accepts QLoRA for supported model with CUDA and recommends bf16 on Ampere+', () => {
    const result = evaluateQloraCapability({
      modelId: 'Qwen/Qwen2.5-0.5B-Instruct',
      hardware: hardware(),
      quantizationMode: '4BIT_NF4',
    });
    expect(result.available).toBe(true);
    expect(result.recommendedComputeDtype).toBe('bfloat16');
    expect(result.doubleQuant).toBe(true);
  });
});
