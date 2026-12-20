import type {
  CreateDatasetRequest,
  CreateDatasetVersionRequest,
  Dataset,
  DatasetListResponse,
  DatasetPreviewResponse,
  DatasetVersion,
  DatasetVersionListResponse,
  UpdateDatasetRequest,
} from '@adapterlab/contracts';
import { apiFetch, getApiBaseUrl } from './client';

export async function listDatasets(projectId: string, signal?: AbortSignal): Promise<Dataset[]> {
  const response = await apiFetch<DatasetListResponse>(
    `/api/v1/projects/${projectId}/datasets`,
    { signal },
  );
  return response.items;
}

export async function createDataset(
  projectId: string,
  input: CreateDatasetRequest,
): Promise<Dataset> {
  return apiFetch<Dataset>(`/api/v1/projects/${projectId}/datasets`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateDataset(id: string, input: UpdateDatasetRequest): Promise<Dataset> {
  return apiFetch<Dataset>(`/api/v1/datasets/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteDataset(id: string): Promise<void> {
  await apiFetch<void>(`/api/v1/datasets/${id}`, { method: 'DELETE' });
}

export async function listDatasetVersions(
  datasetId: string,
  signal?: AbortSignal,
): Promise<DatasetVersion[]> {
  const response = await apiFetch<DatasetVersionListResponse>(
    `/api/v1/datasets/${datasetId}/versions`,
    { signal },
  );
  return response.items;
}

export async function getDatasetVersion(
  versionId: string,
  signal?: AbortSignal,
): Promise<DatasetVersion> {
  return apiFetch<DatasetVersion>(`/api/v1/dataset-versions/${versionId}`, { signal });
}

export async function previewDatasetVersion(
  versionId: string,
  limit = 10,
  signal?: AbortSignal,
): Promise<DatasetPreviewResponse> {
  return apiFetch<DatasetPreviewResponse>(
    `/api/v1/dataset-versions/${versionId}/preview?limit=${limit}`,
    { signal },
  );
}

export async function tombstoneDatasetVersion(versionId: string): Promise<DatasetVersion> {
  return apiFetch<DatasetVersion>(`/api/v1/dataset-versions/${versionId}`, {
    method: 'DELETE',
  });
}

export async function uploadDatasetVersion(
  datasetId: string,
  file: File,
  options: CreateDatasetVersionRequest & { validationFile?: File | null },
): Promise<DatasetVersion> {
  const form = new FormData();
  form.append('file', file);
  form.append('schemaType', options.schemaType);
  if (options.splitMode) {
    form.append('splitMode', options.splitMode);
  }
  if (options.validationRatio != null) {
    form.append('validationRatio', String(options.validationRatio));
  }
  if (options.seed != null) {
    form.append('seed', String(options.seed));
  }
  if (options.validationFile) {
    form.append('validationFile', options.validationFile);
  }

  const response = await fetch(`${getApiBaseUrl()}/api/v1/datasets/${datasetId}/versions`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: form,
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as { message?: string; error?: string };
      detail = payload.message || payload.error || detail;
    } catch {
      detail = `HTTP ${response.status}`;
    }
    throw new Error(detail);
  }

  return (await response.json()) as DatasetVersion;
}
