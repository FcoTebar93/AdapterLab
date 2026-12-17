import type { HardwareCapabilities, QuantizationMode } from '@adapterlab/contracts';
import { lookupSupportedModel } from '../models/registry.js';

export type QloraCapabilityVerdict = {
  available: boolean;
  code: 'OK' | 'MODEL_UNSUPPORTED' | 'CUDA_REQUIRED' | 'OS_UNSUPPORTED' | 'NO_HARDWARE_PROBE';
  message: string;
  recommendedComputeDtype: 'bfloat16' | 'float16' | null;
  doubleQuant: boolean;
};

/**
 * Code-maintained QLoRA matrix (OS × CUDA × model registry flag).
 * Actual bitsandbytes importability is re-checked on the worker at preflight.
 */
export function evaluateQloraCapability(input: {
  modelId: string;
  hardware: HardwareCapabilities | null;
  quantizationMode: QuantizationMode;
}): QloraCapabilityVerdict {
  if (input.quantizationMode === 'NONE') {
    return {
      available: true,
      code: 'OK',
      message: 'LoRA without base-model quantization.',
      recommendedComputeDtype: null,
      doubleQuant: false,
    };
  }

  const entry = lookupSupportedModel(input.modelId);
  if (!entry || !entry.capabilities.qlora) {
    return {
      available: false,
      code: 'MODEL_UNSUPPORTED',
      message: entry
        ? `Model ${input.modelId} is registered but QLoRA is not enabled for it in the capability registry.`
        : `Model ${input.modelId} is not on the supported QLoRA registry.`,
      recommendedComputeDtype: null,
      doubleQuant: false,
    };
  }

  if (!input.hardware) {
    return {
      available: false,
      code: 'NO_HARDWARE_PROBE',
      message:
        'No local worker heartbeat yet. Start the worker probe/heartbeat before selecting QLoRA, or choose quantization NONE.',
      recommendedComputeDtype: null,
      doubleQuant: false,
    };
  }

  const platform = input.hardware.os.platform.toLowerCase();
  // bitsandbytes GPU path: Linux is the primary supported host; Windows/macOS are not offered as supported.
  if (platform === 'darwin') {
    return {
      available: false,
      code: 'OS_UNSUPPORTED',
      message: 'QLoRA (bitsandbytes 4-bit) is not supported on macOS in AdapterLab v1.',
      recommendedComputeDtype: null,
      doubleQuant: false,
    };
  }

  if (!input.hardware.cuda.available || !input.hardware.torch.available) {
    return {
      available: false,
      code: 'CUDA_REQUIRED',
      message:
        input.hardware.cuda.reasonUnavailable ??
        'QLoRA requires a CUDA-capable NVIDIA GPU and a CUDA-enabled PyTorch build.',
      recommendedComputeDtype: null,
      doubleQuant: false,
    };
  }

  const device = input.hardware.cuda.devices[0];
  const computeCapability = device?.computeCapability ?? null;
  // Prefer bf16 when the probe reports a modern GPU (Ampere+ ≈ 8.0); otherwise float16.
  let recommended: 'bfloat16' | 'float16' = 'float16';
  if (computeCapability) {
    const major = Number(String(computeCapability).split('.')[0]);
    if (!Number.isNaN(major) && major >= 8) {
      recommended = 'bfloat16';
    }
  }

  return {
    available: true,
    code: 'OK',
    message: `QLoRA available on ${device?.name ?? 'CUDA device'} (compute dtype ${recommended}, double quant on).`,
    recommendedComputeDtype: recommended,
    doubleQuant: true,
  };
}
