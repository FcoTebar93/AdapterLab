import { and, asc, count, eq, isNull } from 'drizzle-orm';
import type { AppDatabase } from '../../../db/client.js';
import { artifacts, datasets, jobs, projects, type ProjectRow } from '../../../db/schema/index.js';
import type {
  ProjectInsert,
  ProjectPatch,
  ProjectRepository,
} from '../../../domain/ports/project-repository.js';
import type { ProjectRecord } from '../../../domain/projects/project-record.js';

function mapRow(row: ProjectRow): ProjectRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleProjectRepository implements ProjectRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<ProjectRecord[]> {
    const rows = await this.db.select().from(projects).orderBy(asc(projects.name));
    return rows.map(mapRow);
  }

  async findById(id: string): Promise<ProjectRecord | null> {
    const [row] = await this.db.select().from(projects).where(eq(projects.id, id)).limit(1);
    return row ? mapRow(row) : null;
  }

  async insert(values: ProjectInsert): Promise<ProjectRecord> {
    const [row] = await this.db.insert(projects).values(values).returning();
    if (!row) {
      throw new Error('Failed to create project');
    }
    return mapRow(row);
  }

  async update(id: string, patch: ProjectPatch): Promise<ProjectRecord | null> {
    const [row] = await this.db.update(projects).set(patch).where(eq(projects.id, id)).returning();
    return row ? mapRow(row) : null;
  }

  async deleteById(id: string): Promise<boolean> {
    const deleted = await this.db.delete(projects).where(eq(projects.id, id)).returning({ id: projects.id });
    return deleted.length > 0;
  }

  async countArtifacts(projectId: string): Promise<number> {
    const [stats] = await this.db
      .select({ value: count() })
      .from(artifacts)
      .where(eq(artifacts.projectId, projectId));
    return Number(stats?.value ?? 0);
  }

  async countActiveDatasets(projectId: string): Promise<number> {
    const [stats] = await this.db
      .select({ value: count() })
      .from(datasets)
      .where(and(eq(datasets.projectId, projectId), isNull(datasets.deletedAt)));
    return Number(stats?.value ?? 0);
  }

  async countJobs(projectId: string): Promise<number> {
    const [stats] = await this.db.select({ value: count() }).from(jobs).where(eq(jobs.projectId, projectId));
    return Number(stats?.value ?? 0);
  }

  async exists(projectId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    return Boolean(row);
  }
}
