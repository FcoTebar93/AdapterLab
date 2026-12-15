import type {
  CreateProjectRequest,
  Project,
  UpdateProjectRequest,
} from '@adapterlab/contracts';
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import type { AppDatabase } from '../../db/client.js';
import { artifacts, datasets, jobs, projects, type ProjectRow } from '../../db/schema/index.js';

function toIso(value: Date): string {
  return value.toISOString();
}

export function mapProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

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

export async function listProjects(db: AppDatabase): Promise<Project[]> {
  const rows = await db.select().from(projects).orderBy(asc(projects.name));
  return rows.map(mapProject);
}

export async function getProject(db: AppDatabase, id: string): Promise<Project> {
  const [row] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
  if (!row) {
    throw new ProjectNotFoundError(id);
  }
  return mapProject(row);
}

export async function createProject(
  db: AppDatabase,
  input: CreateProjectRequest,
): Promise<Project> {
  const name = normalizeName(input.name);
  const description =
    input.description === undefined ? null : input.description?.trim() || null;

  try {
    const [row] = await db
      .insert(projects)
      .values({
        name,
        description,
      })
      .returning();
    if (!row) {
      throw new Error('Failed to create project');
    }
    return mapProject(row);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ProjectConflictError(`A project named "${name}" already exists`);
    }
    throw error;
  }
}

export async function updateProject(
  db: AppDatabase,
  id: string,
  input: UpdateProjectRequest,
): Promise<Project> {
  if (input.name === undefined && input.description === undefined) {
    throw new ProjectValidationError('Provide at least one field to update');
  }

  const patch: Partial<typeof projects.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.name !== undefined) {
    patch.name = normalizeName(input.name);
  }
  if (input.description !== undefined) {
    patch.description = input.description?.trim() || null;
  }

  try {
    const [row] = await db
      .update(projects)
      .set(patch)
      .where(eq(projects.id, id))
      .returning();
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

export async function deleteProject(db: AppDatabase, id: string): Promise<void> {
  const [artifactStats] = await db
    .select({ value: count() })
    .from(artifacts)
    .where(eq(artifacts.projectId, id));
  if (Number(artifactStats?.value ?? 0) > 0) {
    throw new ProjectConflictError(
      'Project still owns artifacts. Remove dependent resources before deleting the project.',
    );
  }

  const [datasetStats] = await db
    .select({ value: count() })
    .from(datasets)
    .where(and(eq(datasets.projectId, id), isNull(datasets.deletedAt)));
  if (Number(datasetStats?.value ?? 0) > 0) {
    throw new ProjectConflictError(
      'Project still owns datasets. Soft-delete datasets before deleting the project.',
    );
  }

  const [jobStats] = await db
    .select({ value: count() })
    .from(jobs)
    .where(eq(jobs.projectId, id));
  if (Number(jobStats?.value ?? 0) > 0) {
    throw new ProjectConflictError(
      'Project still owns jobs. Remove or archive jobs before deleting the project.',
    );
  }

  const deleted = await db.delete(projects).where(eq(projects.id, id)).returning({ id: projects.id });
  if (deleted.length === 0) {
    throw new ProjectNotFoundError(id);
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}
