import type { ProjectRecord } from '../projects/project-record.js';

export type ProjectInsert = {
  name: string;
  description: string | null;
};

export type ProjectPatch = {
  name?: string;
  description?: string | null;
  updatedAt: Date;
};

export interface ProjectRepository {
  list(): Promise<ProjectRecord[]>;
  findById(id: string): Promise<ProjectRecord | null>;
  insert(values: ProjectInsert): Promise<ProjectRecord>;
  update(id: string, patch: ProjectPatch): Promise<ProjectRecord | null>;
  deleteById(id: string): Promise<boolean>;
  countArtifacts(projectId: string): Promise<number>;
  countActiveDatasets(projectId: string): Promise<number>;
  countJobs(projectId: string): Promise<number>;
  exists(projectId: string): Promise<boolean>;
}
