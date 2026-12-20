import type {
  CreateProjectRequest,
  Project,
  UpdateProjectRequest,
} from '@adapterlab/contracts';
import type { Clock } from '../../domain/ports/clock.js';
import type { ProjectRepository } from '../../domain/ports/project-repository.js';
import type { ProjectRecord } from '../../domain/projects/project-record.js';
import { isUniqueViolation } from '../../domain/shared/db-errors.js';
import { toIso } from '../../domain/shared/time.js';

export class ProjectConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectConflictError';
  }
}

export class ProjectNotFoundError extends Error {
  constructor(id: string) {
    super(`Project not found: ${id}`);
    this.name = 'ProjectNotFoundError';
  }
}

export class ProjectValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectValidationError';
  }
}

export function mapProject(row: ProjectRecord): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

function normalizeName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new ProjectValidationError('Project name is required');
  }
  if (trimmed.length > 120) {
    throw new ProjectValidationError('Project name must be at most 120 characters');
  }
  return trimmed;
}

export class ProjectUseCases {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly clock: Clock,
  ) {}

  async listProjects(): Promise<Project[]> {
    const rows = await this.projects.list();
    return rows.map(mapProject);
  }

  async getProject(id: string): Promise<Project> {
    const row = await this.projects.findById(id);
    if (!row) {
      throw new ProjectNotFoundError(id);
    }
    return mapProject(row);
  }

  async createProject(input: CreateProjectRequest): Promise<Project> {
    const name = normalizeName(input.name);
    const description = input.description === undefined ? null : input.description?.trim() || null;

    try {
      const row = await this.projects.insert({ name, description });
      return mapProject(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ProjectConflictError(`A project named "${name}" already exists`);
      }
      throw error;
    }
  }

  async updateProject(id: string, input: UpdateProjectRequest): Promise<Project> {
    if (input.name === undefined && input.description === undefined) {
      throw new ProjectValidationError('Provide at least one field to update');
    }

    const patch: { name?: string; description?: string | null; updatedAt: Date } = {
      updatedAt: this.clock.now(),
    };
    if (input.name !== undefined) {
      patch.name = normalizeName(input.name);
    }
    if (input.description !== undefined) {
      patch.description = input.description?.trim() || null;
    }

    try {
      const row = await this.projects.update(id, patch);
      if (!row) {
        throw new ProjectNotFoundError(id);
      }
      return mapProject(row);
    } catch (error) {
      if (error instanceof ProjectNotFoundError) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new ProjectConflictError(`A project named "${patch.name}" already exists`);
      }
      throw error;
    }
  }

  async deleteProject(id: string): Promise<void> {
    if ((await this.projects.countArtifacts(id)) > 0) {
      throw new ProjectConflictError(
        'Project still owns artifacts. Remove dependent resources before deleting the project.',
      );
    }
    if ((await this.projects.countActiveDatasets(id)) > 0) {
      throw new ProjectConflictError(
        'Project still owns datasets. Soft-delete datasets before deleting the project.',
      );
    }
    if ((await this.projects.countJobs(id)) > 0) {
      throw new ProjectConflictError(
        'Project still owns jobs. Remove or archive jobs before deleting the project.',
      );
    }

    const deleted = await this.projects.deleteById(id);
    if (!deleted) {
      throw new ProjectNotFoundError(id);
    }
  }
}
