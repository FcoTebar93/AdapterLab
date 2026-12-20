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

export interface HuggingFaceCatalog {
  searchModels(query: string, limit?: number): Promise<HfModelSearchItem[]>;
  getModelInfo(modelId: string, revision?: string | null): Promise<HfModelInfo>;
  getModelConfig(modelId: string, revision: string): Promise<HfModelConfig | null>;
}
