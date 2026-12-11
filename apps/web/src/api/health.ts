import type { SystemHealthResponse } from '@adapterlab/contracts';
import { apiFetch, getApiBaseUrl } from './client';

export async function fetchSystemHealth(signal?: AbortSignal): Promise<SystemHealthResponse> {
  return apiFetch<SystemHealthResponse>('/api/v1/system/health', { signal });
}

export { getApiBaseUrl };
