import type {
  CreateProjectRequest,
  Project,
  ProjectListResponse,
  UpdateProjectRequest,
} from '@adapterlab/contracts';
import { apiFetch } from './client';

const SELECTED_PROJECT_KEY = 'adapterlab.selectedProjectId';

export async function listProjects(signal?: AbortSignal): Promise<Project[]> {
  const response = await apiFetch<ProjectListResponse>('/api/v1/projects', { signal });
  return response.items;
}

export async function createProject(input: CreateProjectRequest): Promise<Project> {
  return apiFetch<Project>('/api/v1/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateProject(id: string, input: UpdateProjectRequest): Promise<Project> {
  return apiFetch<Project>(`/api/v1/projects/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteProject(id: string): Promise<void> {
  await apiFetch<void>(`/api/v1/projects/${id}`, { method: 'DELETE' });
}

export function getSelectedProjectId(): string | null {
  return window.localStorage.getItem(SELECTED_PROJECT_KEY);
}

export function setSelectedProjectId(id: string | null): void {
  if (!id) {
    window.localStorage.removeItem(SELECTED_PROJECT_KEY);
    return;
  }
  window.localStorage.setItem(SELECTED_PROJECT_KEY, id);
}
