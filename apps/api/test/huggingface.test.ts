import { describe, expect, it, vi } from 'vitest';
import { HuggingFaceClient } from '../src/adapters/huggingface/huggingface-client.js';

describe('HuggingFaceClient', () => {
  it('searches metadata without downloading weights', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json([
        {
          id: 'Qwen/Qwen2.5-0.5B-Instruct',
          pipeline_tag: 'text-generation',
          likes: 10,
          downloads: 100,
          gated: false,
        },
      ]),
    );

    const client = new HuggingFaceClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const results = await client.searchModels('qwen');
    expect(results[0]?.id).toBe('Qwen/Qwen2.5-0.5B-Instruct');
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('/api/models');
  });

  it('resolves immutable sha from model info', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/models/')) {
        return Response.json({
          id: 'Qwen/Qwen2.5-0.5B-Instruct',
          sha: 'abc123deadbeef',
          gated: false,
          tags: ['text-generation'],
        });
      }
      return Response.json({
        architectures: ['Qwen2ForCausalLM'],
        model_type: 'qwen2',
      });
    });

    const client = new HuggingFaceClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const info = await client.getModelInfo('Qwen/Qwen2.5-0.5B-Instruct');
    expect(info.sha).toBe('abc123deadbeef');
    const config = await client.getModelConfig('Qwen/Qwen2.5-0.5B-Instruct', info.sha);
    expect(config?.architectures?.[0]).toBe('Qwen2ForCausalLM');
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain('/raw/');
  });
});
