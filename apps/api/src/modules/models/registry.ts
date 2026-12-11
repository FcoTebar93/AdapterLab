import type { ModelSupportStatus } from '@adapterlab/contracts';

export type SupportedModelEntry = {
  modelId: string;
  architectures: string[];
  supportStatus: Exclude<ModelSupportStatus, 'UNSUPPORTED'>;
  notes: string;
  capabilities: {
    sft: boolean;
    lora: boolean;
    qlora: boolean;
    causalLm: boolean;
  };
};

/**
 * Code-maintained allowlist / capability registry.
 * Resolution still pins an immutable HF revision; this only declares known support.
 */
export const SUPPORTED_MODEL_REGISTRY: SupportedModelEntry[] = [
  {
    modelId: 'Qwen/Qwen2.5-0.5B-Instruct',
    architectures: ['Qwen2ForCausalLM'],
    supportStatus: 'SUPPORTED',
    notes: 'Tiny instruct model suitable for CPU/GPU smoke training later.',
    capabilities: { sft: true, lora: true, qlora: true, causalLm: true },
  },
  {
    modelId: 'Qwen/Qwen2.5-1.5B-Instruct',
    architectures: ['Qwen2ForCausalLM'],
    supportStatus: 'SUPPORTED',
    notes: 'Small instruct model; prefer GPU for QLoRA.',
    capabilities: { sft: true, lora: true, qlora: true, causalLm: true },
  },
  {
    modelId: 'meta-llama/Llama-3.2-1B-Instruct',
    architectures: ['LlamaForCausalLM'],
    supportStatus: 'SUPPORTED',
    notes: 'Gated model; requires Hugging Face access token for metadata/weights.',
    capabilities: { sft: true, lora: true, qlora: true, causalLm: true },
  },
  {
    modelId: 'meta-llama/Llama-3.2-3B-Instruct',
    architectures: ['LlamaForCausalLM'],
    supportStatus: 'SUPPORTED',
    notes: 'Gated model; GPU recommended.',
    capabilities: { sft: true, lora: true, qlora: true, causalLm: true },
  },
  {
    modelId: 'microsoft/Phi-3.5-mini-instruct',
    architectures: ['Phi3ForCausalLM'],
    supportStatus: 'SUPPORTED',
    notes: 'Compact instruct model with chat template support.',
    capabilities: { sft: true, lora: true, qlora: true, causalLm: true },
  },
  {
    modelId: 'HuggingFaceH4/tiny-random-LlamaForCausalLM',
    architectures: ['LlamaForCausalLM'],
    supportStatus: 'EXPERIMENTAL',
    notes: 'Tiny random weights for CI/dev smoke paths only — not for real adapters.',
    capabilities: { sft: true, lora: true, qlora: false, causalLm: true },
  },
];

const byModelId = new Map(
  SUPPORTED_MODEL_REGISTRY.map((entry) => [entry.modelId.toLowerCase(), entry]),
);

export function lookupSupportedModel(modelId: string): SupportedModelEntry | null {
  return byModelId.get(modelId.trim().toLowerCase()) ?? null;
}

export function classifyModelSupport(
  modelId: string,
  architecture: string | null,
): { supportStatus: ModelSupportStatus; supportNotes: string | null; capabilities: Record<string, unknown> } {
  const entry = lookupSupportedModel(modelId);
  if (entry) {
    if (
      architecture &&
      entry.architectures.length > 0 &&
      !entry.architectures.some((item) => item.toLowerCase() === architecture.toLowerCase())
    ) {
      return {
        supportStatus: 'EXPERIMENTAL',
        supportNotes: `Registry expected architecture ${entry.architectures.join(', ')} but HF reported ${architecture}.`,
        capabilities: entry.capabilities,
      };
    }
    return {
      supportStatus: entry.supportStatus,
      supportNotes: entry.notes,
      capabilities: entry.capabilities,
    };
  }

  if (architecture && /ForCausalLM$/i.test(architecture)) {
    return {
      supportStatus: 'UNSUPPORTED',
      supportNotes:
        'Causal LM architecture detected, but this model is not on the AdapterLab supported-model registry yet.',
      capabilities: { sft: false, lora: false, qlora: false, causalLm: true },
    };
  }

  return {
    supportStatus: 'UNSUPPORTED',
    supportNotes: 'Model is outside the AdapterLab allowlist. Training will be rejected until it is registered.',
    capabilities: { sft: false, lora: false, qlora: false, causalLm: false },
  };
}

export function listRegisteredModels(): SupportedModelEntry[] {
  return [...SUPPORTED_MODEL_REGISTRY];
}
