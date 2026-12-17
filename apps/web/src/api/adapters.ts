import type {
  Adapter,
  AdapterExportResult,
  AdapterListResponse,
  AdapterVersion,
  AdapterVersionListResponse,
} from '@adapterlab/contracts';
import { apiFetch, getApiBaseUrl } from './client';

export async function listAdapters(projectId: string, signal?: AbortSignal): Promise<Adapter[]> {
  const response = await apiFetch<AdapterListResponse>(`/api/v1/projects/${projectId}/adapters`, {
    signal,
  });
  return response.items;
}

export async function listAdapterVersions(
  adapterId: string,
  signal?: AbortSignal,
): Promise<AdapterVersion[]> {
  const response = await apiFetch<AdapterVersionListResponse>(
    `/api/v1/adapters/${adapterId}/versions`,
    { signal },
  );
  return response.items;
}

export async function getAdapterVersion(
  id: string,
  signal?: AbortSignal,
): Promise<AdapterVersion> {
  return apiFetch<AdapterVersion>(`/api/v1/adapter-versions/${id}`, { signal });
}

export async function exportAdapterFolder(
  id: string,
  signal?: AbortSignal,
): Promise<AdapterExportResult> {
  return apiFetch<AdapterExportResult>(
    `/api/v1/adapter-versions/${id}/export?format=FOLDER`,
    { signal },
  );
}

export async function tombstoneAdapterVersion(id: string): Promise<AdapterVersion> {
  return apiFetch<AdapterVersion>(`/api/v1/adapter-versions/${id}`, {
    method: 'DELETE',
  });
}

export function adapterZipDownloadUrl(id: string): string {
  return `${getApiBaseUrl()}/api/v1/adapter-versions/${id}/export?format=ZIP`;
}
