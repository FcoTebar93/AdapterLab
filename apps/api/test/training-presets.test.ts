import { Value } from '@sinclair/typebox/value';
import { TrainingRunConfigSchema } from '@adapterlab/contracts';
import { describe, expect, it } from 'vitest';
import { listPresetCatalog, resolveTrainingConfig } from '../src/modules/training/presets.js';

describe('training presets', () => {
  it('exposes QUICK, BALANCED and CUSTOM templates', () => {
    const items = listPresetCatalog();
    expect(items.map((item) => item.preset)).toEqual(['QUICK', 'BALANCED', 'CUSTOM']);
    for (const item of items) {
      expect(Value.Check(TrainingRunConfigSchema, item.config)).toBe(true);
    }
  });

  it('resolves QLoRA with compute dtype and double quant', () => {
    const config = resolveTrainingConfig(
      {
        name: 'run',
        adapterName: 'adapter',
        baseModelId: 'm',
        datasetVersionId: 'd',
        preset: 'QUICK',
        quantizationMode: '4BIT_NF4',
      },
      { computeDtype: 'bfloat16', doubleQuant: true },
    );
    expect(config.quantizationMode).toBe('4BIT_NF4');
    expect(config.quantization.mode).toBe('4BIT_NF4');
    expect(config.quantization.computeDtype).toBe('bfloat16');
    expect(config.quantization.doubleQuant).toBe(true);
    expect(config.adapterMethod).toBe('LORA');
    expect(Value.Check(TrainingRunConfigSchema, config)).toBe(true);
  });

  it('applies CUSTOM overrides on the Quick baseline', () => {
    const config = resolveTrainingConfig({
      name: 'run',
      adapterName: 'adapter',
      baseModelId: 'm',
      datasetVersionId: 'd',
      preset: 'CUSTOM',
      seed: 9,
      custom: {
        adapter: { rank: 32, alpha: 64 },
        optimization: { maxSteps: 3, learningRate: 0.00005 },
      },
    });
    expect(config.adapter.rank).toBe(32);
    expect(config.adapter.alpha).toBe(64);
    expect(config.optimization.maxSteps).toBe(3);
    expect(config.optimization.learningRate).toBe(0.00005);
    expect(config.seed).toBe(9);
    expect(Value.Check(TrainingRunConfigSchema, config)).toBe(true);
  });
});
