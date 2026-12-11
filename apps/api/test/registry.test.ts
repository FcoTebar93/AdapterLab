import { describe, expect, it } from 'vitest';
import { classifyModelSupport, lookupSupportedModel } from '../src/modules/models/registry.js';

describe('supported model registry', () => {
  it('classifies allowlisted models as supported', () => {
    const entry = lookupSupportedModel('Qwen/Qwen2.5-0.5B-Instruct');
    expect(entry?.supportStatus).toBe('SUPPORTED');

    const result = classifyModelSupport('Qwen/Qwen2.5-0.5B-Instruct', 'Qwen2ForCausalLM');
    expect(result.supportStatus).toBe('SUPPORTED');
    expect(result.capabilities).toMatchObject({ lora: true, causalLm: true });
  });

  it('marks unknown models as unsupported with an explanation', () => {
    const result = classifyModelSupport('someone/unknown-model', 'LlamaForCausalLM');
    expect(result.supportStatus).toBe('UNSUPPORTED');
    expect(result.supportNotes).toMatch(/not on the AdapterLab supported-model registry/i);
  });
});
