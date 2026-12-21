import type { AdapterRepository } from './adapter-repository.js';
import type { ArtifactGrantRepository } from './artifact-grant-repository.js';
import type { ArtifactRepository } from './artifact-repository.js';
import type { BaseModelRepository } from './base-model-repository.js';
import type { ComputeTargetRepository } from './compute-target-repository.js';
import type { DatasetRepository } from './dataset-repository.js';
import type { DeploymentRepository } from './deployment-repository.js';
import type { EvaluationRepository } from './evaluation-repository.js';
import type { JobRepository } from './job-repository.js';
import type { OutboxRepository } from './outbox-repository.js';
import type { ProjectRepository } from './project-repository.js';
import type { TrainingRunRepository } from './training-run-repository.js';

export type PersistencePorts = {
  projects: ProjectRepository;
  models: BaseModelRepository;
  datasets: DatasetRepository;
  artifacts: ArtifactRepository;
  jobs: JobRepository;
  outbox: OutboxRepository;
  trainingRuns: TrainingRunRepository;
  adapters: AdapterRepository;
  evaluations: EvaluationRepository;
  deployments: DeploymentRepository;
  computeTargets: ComputeTargetRepository;
  artifactGrants: ArtifactGrantRepository;
};

export interface UnitOfWork {
  readonly ports: PersistencePorts;
  transaction<T>(work: (ports: PersistencePorts) => Promise<T>): Promise<T>;
}
