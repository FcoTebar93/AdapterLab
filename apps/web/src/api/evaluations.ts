import type {
  CreateEvaluationRunRequest,
  EvaluationReportResponse,
  EvaluationRun,
  EvaluationRunListResponse,
} from '@adapterlab/contracts';
import { apiFetch } from './client';

export async function listEvaluationRuns(
  projectId: string,
  adapterVersionId?: string,
  signal?: AbortSignal,
): Promise<EvaluationRun[]> {
  const params = new URLSearchParams();
  if (adapterVersionId) params.set('adapterVersionId', adapterVersionId);
  const query = params.toString();
  const response = await apiFetch<EvaluationRunListResponse>(
    `/api/v1/projects/${projectId}/evaluation-runs${query ? `?${query}` : ''}`,
    { signal },
  );
  return response.items;
}

export async function createEvaluationRun(
  projectId: string,
  body: CreateEvaluationRunRequest,
): Promise<EvaluationRun> {
  return apiFetch<EvaluationRun>(`/api/v1/projects/${projectId}/evaluation-runs`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function getEvaluationRun(id: string, signal?: AbortSignal): Promise<EvaluationRun> {
  return apiFetch<EvaluationRun>(`/api/v1/evaluation-runs/${id}`, { signal });
}

export async function getEvaluationReport(
  id: string,
  signal?: AbortSignal,
): Promise<EvaluationReportResponse> {
  return apiFetch<EvaluationReportResponse>(`/api/v1/evaluation-runs/${id}/report`, { signal });
}
