import type {
  CreateTrainingRunRequest,
  OptimizationConfig,
  QuantizationMode,
  TrainingPreset,
  TrainingRunConfig,
} from '@adapterlab/contracts';

const DEFAULT_TARGET_MODULES = ['q_proj', 'v_proj'] as const;

function baseAdapter() {
  return {
    method: 'LORA' as const,
    rank: 8,
    alpha: 16,
    dropout: 0.05,
    targetModules: [...DEFAULT_TARGET_MODULES],
    bias: 'none' as const,
    modulesToSave: [] as string[],
  };
}

function quickOptimization(): OptimizationConfig {
  return {
    learningRate: 0.0002,
    epochs: 1,
    perDeviceTrainBatchSize: 1,
    gradientAccumulationSteps: 1,
    maxSeqLength: 256,
    warmupRatio: 0,
    weightDecay: 0,
    lrSchedulerType: 'constant',
    gradientCheckpointing: false,
    loggingSteps: 1,
    evalSteps: null,
    saveSteps: null,
    maxSteps: 20,
  };
}

function balancedOptimization(): OptimizationConfig {
  return {
    learningRate: 0.0001,
    epochs: 3,
    perDeviceTrainBatchSize: 1,
    gradientAccumulationSteps: 8,
    maxSeqLength: 1024,
    warmupRatio: 0.03,
    weightDecay: 0.01,
    lrSchedulerType: 'cosine',
    gradientCheckpointing: true,
    loggingSteps: 10,
    evalSteps: 50,
    saveSteps: 100,
    maxSteps: null,
  };
}

function quantizationBlock(
  mode: QuantizationMode,
  resolved?: { computeDtype?: string | null; doubleQuant?: boolean | null },
) {
  if (mode === 'NONE') {
    return {
      quantizationMode: mode,
      quantization: { mode, computeDtype: null, doubleQuant: null },
    } as const;
  }
  return {
    quantizationMode: mode,
    quantization: {
      mode,
      computeDtype: resolved?.computeDtype ?? 'float16',
      doubleQuant: resolved?.doubleQuant ?? true,
    },
  } as const;
}

export function presetTemplate(
  preset: TrainingPreset,
  adapterName: string,
  seed: number,
  quantizationMode: QuantizationMode = 'NONE',
): TrainingRunConfig {
  const quant = quantizationBlock(quantizationMode);
  if (preset === 'BALANCED') {
    return {
      schemaVersion: 1,
      trainingMethod: 'SFT',
      adapterMethod: 'LORA',
      ...quant,
      preset,
      seed,
      adapterName,
      adapter: {
        ...baseAdapter(),
        rank: 16,
        alpha: 32,
      },
      optimization: balancedOptimization(),
    };
  }

  return {
    schemaVersion: 1,
    trainingMethod: 'SFT',
    adapterMethod: 'LORA',
    ...quant,
    preset,
    seed,
    adapterName,
    adapter: baseAdapter(),
    optimization: quickOptimization(),
  };
}

export function resolveTrainingConfig(
  input: CreateTrainingRunRequest,
  resolvedQuant?: { computeDtype?: string | null; doubleQuant?: boolean | null },
): TrainingRunConfig {
  const seed = input.seed ?? 42;
  const quantizationMode = input.quantizationMode ?? 'NONE';
  const base = presetTemplate(input.preset, input.adapterName.trim(), seed, quantizationMode);
  const quant = quantizationBlock(quantizationMode, resolvedQuant);

  if (input.preset !== 'CUSTOM') {
    return {
      ...base,
      ...quant,
    };
  }

  const customAdapter = input.custom?.adapter ?? {};
  const customOpt = input.custom?.optimization ?? {};

  return {
    ...base,
    ...quant,
    adapter: {
      method: 'LORA',
      rank: customAdapter.rank ?? base.adapter.rank,
      alpha: customAdapter.alpha ?? base.adapter.alpha,
      dropout: customAdapter.dropout ?? base.adapter.dropout,
      targetModules: customAdapter.targetModules ?? base.adapter.targetModules,
      bias: customAdapter.bias ?? base.adapter.bias,
      modulesToSave: customAdapter.modulesToSave ?? base.adapter.modulesToSave,
    },
    optimization: {
      learningRate: customOpt.learningRate ?? base.optimization.learningRate,
      epochs: customOpt.epochs ?? base.optimization.epochs,
      perDeviceTrainBatchSize:
        customOpt.perDeviceTrainBatchSize ?? base.optimization.perDeviceTrainBatchSize,
      gradientAccumulationSteps:
        customOpt.gradientAccumulationSteps ?? base.optimization.gradientAccumulationSteps,
      maxSeqLength: customOpt.maxSeqLength ?? base.optimization.maxSeqLength,
      warmupRatio: customOpt.warmupRatio ?? base.optimization.warmupRatio,
      weightDecay: customOpt.weightDecay ?? base.optimization.weightDecay,
      lrSchedulerType: customOpt.lrSchedulerType ?? base.optimization.lrSchedulerType,
      gradientCheckpointing:
        customOpt.gradientCheckpointing ?? base.optimization.gradientCheckpointing,
      loggingSteps: customOpt.loggingSteps ?? base.optimization.loggingSteps,
      evalSteps: customOpt.evalSteps === undefined ? base.optimization.evalSteps : customOpt.evalSteps,
      saveSteps: customOpt.saveSteps === undefined ? base.optimization.saveSteps : customOpt.saveSteps,
      maxSteps: customOpt.maxSteps === undefined ? base.optimization.maxSteps : customOpt.maxSteps,
    },
  };
}

export function listPresetCatalog(adapterName = 'adapter', seed = 42) {
  return (['QUICK', 'BALANCED', 'CUSTOM'] as const).map((preset) => ({
    preset,
    label: preset === 'QUICK' ? 'Quick' : preset === 'BALANCED' ? 'Balanced' : 'Custom',
    description:
      preset === 'QUICK'
        ? 'Short CPU/GPU-friendly smoke run with small LoRA rank and capped steps.'
        : preset === 'BALANCED'
          ? 'General LoRA/QLoRA SFT baseline with longer sequences and cosine schedule.'
          : 'Start from Quick defaults and override individual hyperparameters.',
    config: presetTemplate(preset, adapterName, seed, 'NONE'),
  }));
}
