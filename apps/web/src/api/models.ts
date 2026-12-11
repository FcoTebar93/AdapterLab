import type {
  BaseModel,
  BaseModelListResponse,
  ModelSearchResponse,
  ResolveModelRequest,
  ResolveModelResponse,
} from '@adapterlab/contracts';
import { apiFetch } from './client';

export async function searchModels(query: string, signal?: AbortSignal): Promise<ModelSearchResponse> {
  const params = new URLSearchParams({ q: query });
  return apiFetch<ModelSearchResponse>(`/api/v1/models/search?${params}`, { signal });
}

export async function resolveModel(input: ResolveModelRequest): Promise<ResolveModelResponse> {
  return apiFetch<ResolveModelResponse>('/api/v1/models/resolve', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listResolvedModels(signal?: AbortSignal): Promise<BaseModel[]> {
  const response = await apiFetch<BaseModelListResponse>('/api/v1/models', { signal });
  return response.items;
}
