import type {
  ComputeTarget,
  ComputeTargetListResponse,
  RegisterRemoteAgentResponse,
} from '@adapterlab/contracts';
import { apiFetch } from './client';

export async function listComputeTargets(signal?: AbortSignal): Promise<ComputeTarget[]> {
  const response = await apiFetch<ComputeTargetListResponse>('/api/v1/compute-targets', {
    signal,
  });
  return response.items;
}

export async function registerRemoteAgent(name: string): Promise<RegisterRemoteAgentResponse> {
  return apiFetch<RegisterRemoteAgentResponse>('/api/v1/compute-targets/remote', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export async function revokeRemoteAgent(id: string): Promise<ComputeTarget> {
  return apiFetch<ComputeTarget>(`/api/v1/compute-targets/${id}/revoke`, {
    method: 'POST',
  });
}
