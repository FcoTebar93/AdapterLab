import type { HuggingFaceCatalog } from '../../domain/ports/huggingface-catalog.js';

export type HfModelSearchItem = {
  id: string;
  pipeline_tag?: string | null;
  likes?: number | null;
  downloads?: number | null;
  gated?: boolean | string | null;
};

export type HfModelInfo = {
  id: string;
  sha: string;
  pipeline_tag?: string | null;
  gated?: boolean | string | null;
  cardData?: Record<string, unknown> | null;
  siblings?: Array<{ rfilename: string }>;
  tags?: string[];
};

export type HfModelConfig = {
  architectures?: string[];
  model_type?: string;
  num_parameters?: number;
  torch_dtype?: string;
};

function isGated(value: boolean | string | null | undefined): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length > 0 && value !== 'false';
  return false;
}

export function normalizeGated(value: boolean | string | null | undefined): boolean {
  return isGated(value);
}

export class HuggingFaceClient implements HuggingFaceCatalog {
  constructor(
    private readonly options: {
      token?: string | null;
      fetchImpl?: typeof fetch;
      baseUrl?: string;
    } = {},
  ) {}

  private get fetchImpl(): typeof fetch {
    return this.options.fetchImpl ?? fetch;
  }

  private get baseUrl(): string {
    return this.options.baseUrl ?? 'https://huggingface.co';
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'AdapterLab/0.1 (+local-first; metadata-only)',
    };
    if (this.options.token) {
      headers.Authorization = `Bearer ${this.options.token}`;
    }
    return headers;
  }

  async searchModels(query: string, limit = 12): Promise<HfModelSearchItem[]> {
    const url = new URL(`${this.baseUrl}/api/models`);
    url.searchParams.set('search', query);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('sort', 'downloads');
    url.searchParams.set('direction', '-1');
    url.searchParams.set('filter', 'text-generation');

    const response = await this.fetchImpl(url, { headers: this.headers() });
    if (!response.ok) {
      throw new Error(`Hugging Face search failed with HTTP ${response.status}`);
    }
    return (await response.json()) as HfModelSearchItem[];
  }

  async getModelInfo(modelId: string, revision?: string | null): Promise<HfModelInfo> {
    const encoded = encodeURIComponent(modelId).replace(/%2F/g, '/');
    const url = revision
      ? `${this.baseUrl}/api/models/${encoded}/revision/${encodeURIComponent(revision)}`
      : `${this.baseUrl}/api/models/${encoded}`;

    const response = await this.fetchImpl(url, { headers: this.headers() });
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `Hugging Face denied access to ${modelId}. If the model is gated, set HF_TOKEN and accept the model license.`,
      );
    }
    if (response.status === 404) {
      throw new Error(`Hugging Face model not found: ${modelId}`);
    }
    if (!response.ok) {
      throw new Error(`Hugging Face model lookup failed with HTTP ${response.status}`);
    }
    return (await response.json()) as HfModelInfo;
  }

  /**
   * Fetch config.json via the Hub raw endpoint. Does not download model weights.
   */
  async getModelConfig(modelId: string, revision: string): Promise<HfModelConfig | null> {
    const encoded = encodeURIComponent(modelId).replace(/%2F/g, '/');
    const url = `${this.baseUrl}/${encoded}/raw/${encodeURIComponent(revision)}/config.json`;
    const response = await this.fetchImpl(url, { headers: this.headers() });
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new Error(`Failed to read config.json for ${modelId}@${revision} (HTTP ${response.status})`);
    }
    return (await response.json()) as HfModelConfig;
  }
}
