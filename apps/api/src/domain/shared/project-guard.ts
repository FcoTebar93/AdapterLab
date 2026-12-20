import type { ProjectRepository } from '../ports/project-repository.js';
import { DomainValidationError } from './errors.js';

export async function requireProject(
  projects: ProjectRepository,
  projectId: string,
  createError: (message: string) => Error = (message) => new DomainValidationError(message),
): Promise<void> {
  const exists = await projects.exists(projectId);
  if (!exists) {
    throw createError(`Project not found: ${projectId}`);
  }
}
