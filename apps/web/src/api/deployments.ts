import type {
  CreateDeploymentRequest,
  Deployment,
  DeploymentChatRequest,
  DeploymentChatResponse,
  DeploymentListResponse,
} from '@adapterlab/contracts';
import { apiFetch } from './client';

export async function listDeployments(
  projectId: string,
  signal?: AbortSignal,
): Promise<Deployment[]> {
  const response = await apiFetch<DeploymentListResponse>(
    `/api/v1/projects/${projectId}/deployments`,
    { signal },
  );
  return response.items;
}

export async function createDeployment(
  projectId: string,
  body: CreateDeploymentRequest,
): Promise<Deployment> {
  return apiFetch<Deployment>(`/api/v1/projects/${projectId}/deployments`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function getDeployment(id: string, signal?: AbortSignal): Promise<Deployment> {
  return apiFetch<Deployment>(`/api/v1/deployments/${id}`, { signal });
}

export async function stopDeployment(id: string): Promise<Deployment> {
  return apiFetch<Deployment>(`/api/v1/deployments/${id}/stop`, {
    method: 'POST',
  });
}

export async function chatCompletions(
  id: string,
  body: DeploymentChatRequest,
): Promise<DeploymentChatResponse> {
  return apiFetch<DeploymentChatResponse>(`/api/v1/deployments/${id}/chat/completions`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
