import type { AppDatabase } from '../../../db/client.js';
import type { PersistencePorts, UnitOfWork } from '../../../domain/ports/unit-of-work.js';
import { DrizzleAdapterRepository } from './adapter-repository.js';
import { DrizzleArtifactGrantRepository } from './artifact-grant-repository.js';
import { DrizzleArtifactRepository } from './artifact-repository.js';
import { DrizzleBaseModelRepository } from './base-model-repository.js';
import { DrizzleComputeTargetRepository } from './compute-target-repository.js';
import { DrizzleDatasetRepository } from './dataset-repository.js';
import { DrizzleDeploymentRepository } from './deployment-repository.js';
import type { DrizzleExecutor } from './executor.js';
import { DrizzleEvaluationRepository } from './evaluation-repository.js';
import { DrizzleJobRepository } from './job-repository.js';
import { DrizzleOutboxRepository } from './outbox-repository.js';
import { DrizzleProjectRepository } from './project-repository.js';
import { DrizzleTrainingRunRepository } from './training-run-repository.js';

export function createDrizzlePorts(db: DrizzleExecutor): PersistencePorts {
  return {
    projects: new DrizzleProjectRepository(db),
    models: new DrizzleBaseModelRepository(db),
    datasets: new DrizzleDatasetRepository(db),
    artifacts: new DrizzleArtifactRepository(db),
    jobs: new DrizzleJobRepository(db),
    outbox: new DrizzleOutboxRepository(db),
    trainingRuns: new DrizzleTrainingRunRepository(db),
    adapters: new DrizzleAdapterRepository(db),
    evaluations: new DrizzleEvaluationRepository(db),
    deployments: new DrizzleDeploymentRepository(db),
    computeTargets: new DrizzleComputeTargetRepository(db),
    artifactGrants: new DrizzleArtifactGrantRepository(db),
  };
}

export class DrizzleUnitOfWork implements UnitOfWork {
  readonly ports: PersistencePorts;

  constructor(private readonly db: AppDatabase) {
    this.ports = createDrizzlePorts(db);
  }

  async transaction<T>(work: (ports: PersistencePorts) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => work(createDrizzlePorts(tx as unknown as DrizzleExecutor)));
  }
}
