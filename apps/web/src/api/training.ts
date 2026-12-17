import type {
  CreateTrainingRunRequest,
  QuantizationMode,
  QloraCapabilityResponse,
  TrainingPresetCatalog,
  TrainingRun,
  TrainingRunListResponse,
} from '@adapterlab/contracts';
import { apiFetch } from './client';

export async function listTrainingPresets(signal?: AbortSignal): Promise<TrainingPresetCatalog['items']> {
  const response = await apiFetch<TrainingPresetCatalog>('/api/v1/training/presets', { signal });
  return response.items;
}

export async function fetchQloraCapability(
  modelId: string,
  quantizationMode: QuantizationMode = '4BIT_NF4',
  signal?: AbortSignal,
): Promise<QloraCapabilityResponse> {
  const params = new URLSearchParams({
    modelId,
    quantizationMode,
  });
  return apiFetch<QloraCapabilityResponse>(`/api/v1/training/qlora-capability?${params}`, {
    signal,
  });
}

export async function listTrainingRuns(
  projectId: string,
  signal?: AbortSignal,
): Promise<TrainingRun[]> {
  const response = await apiFetch<TrainingRunListResponse>(
    `/api/v1/projects/${projectId}/training-runs`,
    { signal },
  );
  return response.items;
}

export async function getTrainingRun(id: string, signal?: AbortSignal): Promise<TrainingRun> {
  return apiFetch<TrainingRun>(`/api/v1/training-runs/${id}`, { signal });
}

export async function createTrainingRun(
  projectId: string,
  body: CreateTrainingRunRequest,
): Promise<TrainingRun> {
  return apiFetch<TrainingRun>(`/api/v1/projects/${projectId}/training-runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
