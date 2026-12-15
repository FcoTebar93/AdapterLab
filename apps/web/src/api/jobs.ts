import type { Job, JobEvent, JobEventListResponse, JobListResponse } from '@adapterlab/contracts';
import { apiFetch, getApiBaseUrl } from './client';

export async function listJobs(projectId: string, signal?: AbortSignal): Promise<Job[]> {
  const response = await apiFetch<JobListResponse>(`/api/v1/projects/${projectId}/jobs`, {
    signal,
  });
  return response.items;
}

export async function getJob(jobId: string, signal?: AbortSignal): Promise<Job> {
  return apiFetch<Job>(`/api/v1/jobs/${jobId}`, { signal });
}

export async function listJobEvents(
  jobId: string,
  after = 0,
  signal?: AbortSignal,
): Promise<JobEvent[]> {
  const response = await apiFetch<JobEventListResponse>(
    `/api/v1/jobs/${jobId}/events?after=${after}`,
    { signal },
  );
  return response.items;
}

export async function cancelJob(jobId: string): Promise<Job> {
  return apiFetch<Job>(`/api/v1/jobs/${jobId}/cancel`, { method: 'POST' });
}

export function openJobEventStream(
  jobId: string,
  handlers: {
    onEvent: (event: JobEvent) => void;
    onEnd?: (status: string) => void;
    onError?: (error: Event) => void;
  },
): () => void {
  const source = new EventSource(`${getApiBaseUrl()}/api/v1/jobs/${jobId}/events/stream`);

  const handlePayload = (raw: MessageEvent<string>) => {
    try {
      const parsed = JSON.parse(raw.data) as JobEvent;
      handlers.onEvent(parsed);
    } catch {
      // ignore malformed frames
    }
  };

  for (const type of ['STATE_CHANGED', 'PROGRESS', 'LOG', 'WARNING', 'METRIC', 'HEARTBEAT']) {
    source.addEventListener(type, handlePayload as EventListener);
  }
  source.onmessage = handlePayload;

  source.addEventListener('stream_end', ((raw: MessageEvent<string>) => {
    try {
      const parsed = JSON.parse(raw.data) as { status?: string };
      handlers.onEnd?.(parsed.status ?? 'SUCCEEDED');
    } catch {
      handlers.onEnd?.('SUCCEEDED');
    }
    source.close();
  }) as EventListener);

  source.onerror = (error) => {
    handlers.onError?.(error);
  };

  return () => source.close();
}
