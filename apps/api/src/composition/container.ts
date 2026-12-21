import type { Redis } from 'ioredis';
import type { Sql } from 'postgres';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/client.js';
import { LocalFilesystemArtifactStorage } from '../adapters/storage/local-filesystem-artifact-storage.js';
import { FilesystemGpuLease } from '../adapters/process/filesystem-gpu-lease.js';
import { NodePortAllocator } from '../adapters/process/node-port-allocator.js';
import { NodeRuntimeProcess } from '../adapters/process/deployment-supervisor.js';
import { RedisJobQueue } from '../adapters/queue/redis-job-queue.js';
import { DrizzleUnitOfWork } from '../adapters/persistence/drizzle/unit-of-work.js';
import { FilesystemJsonlProcessor } from '../adapters/files/jsonl-processor.js';
import { HuggingFaceClient } from '../adapters/huggingface/huggingface-client.js';
import { LocalDiskProbe } from '../adapters/system/local-disk-probe.js';
import { PostgresHealthProbe } from '../adapters/system/postgres-health-probe.js';
import { RedisHealthProbe } from '../adapters/system/redis-health-probe.js';
import { AdapterUseCases } from '../application/adapters/adapter-use-cases.js';
import { AgentUseCases } from '../application/agents/agent-use-cases.js';
import { DatasetUseCases } from '../application/datasets/dataset-use-cases.js';
import { DeploymentUseCases } from '../application/deployments/deployment-use-cases.js';
import { EvaluationUseCases } from '../application/evaluations/evaluation-use-cases.js';
import { JobUseCases } from '../application/jobs/job-use-cases.js';
import { ModelUseCases } from '../application/models/model-use-cases.js';
import { ProjectUseCases } from '../application/projects/project-use-cases.js';
import { ComputeTargetUseCases } from '../application/system/compute-targets.js';
import { SystemCapabilitiesUseCases } from '../application/system/capabilities.js';
import { HealthUseCases } from '../application/system/health.js';
import { MaintenanceUseCases } from '../application/system/maintenance.js';
import { TrainingUseCases } from '../application/training/training-use-cases.js';
import { SystemClock, type Clock } from '../domain/ports/clock.js';
import type { ArtifactStorage } from '../domain/ports/artifact-storage.js';
import type { DiskProbe } from '../domain/ports/disk-probe.js';
import type { GpuLeasePort } from '../domain/ports/gpu-lease.js';
import type { JobQueue } from '../domain/ports/job-queue.js';
import type { RuntimeProcessPort } from '../domain/ports/runtime-process.js';
import type { UnitOfWork } from '../domain/ports/unit-of-work.js';

export type AppContainer = {
  config: AppConfig;
  db: AppDatabase;
  redis: Redis | null;
  clock: Clock;
  storage: ArtifactStorage;
  unitOfWork: UnitOfWork;
  gpuLease: GpuLeasePort;
  runtime: RuntimeProcessPort;
  jobQueue: JobQueue | null;
  disk: DiskProbe;
  projects: ProjectUseCases;
  models: ModelUseCases;
  datasets: DatasetUseCases;
  jobs: JobUseCases;
  training: TrainingUseCases;
  adapters: AdapterUseCases;
  evaluations: EvaluationUseCases;
  deployments: DeploymentUseCases;
  agents: AgentUseCases;
  computeTargets: ComputeTargetUseCases;
  capabilities: SystemCapabilitiesUseCases;
  maintenance: MaintenanceUseCases;
  health: HealthUseCases;
};

export function createContainer(options: {
  config: AppConfig;
  db: AppDatabase;
  sql: Sql;
  redis?: Redis | null;
  clock?: Clock;
  storage?: ArtifactStorage;
  huggingFace?: HuggingFaceClient;
  log?: {
    info: (obj: object | string, msg?: string) => void;
    warn: (obj: object | string, msg?: string) => void;
    error: (obj: object | string, msg?: string) => void;
  };
}): AppContainer {
  const clock = options.clock ?? new SystemClock();
  const storage = options.storage ?? new LocalFilesystemArtifactStorage(options.config.dataDir);
  const unitOfWork = new DrizzleUnitOfWork(options.db);
  const ports = unitOfWork.ports;
  const huggingFace =
    options.huggingFace ??
    new HuggingFaceClient({
      token: options.config.hfToken,
    });
  const gpuLease = new FilesystemGpuLease(options.config.dataDir);
  const log = options.log ?? {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  const runtime = new NodeRuntimeProcess(ports.deployments, ports.jobs, gpuLease, log);
  const jobQueue = options.redis ? new RedisJobQueue(options.redis) : null;
  const computeTargets = new ComputeTargetUseCases(ports.computeTargets, clock);
  const disk = new LocalDiskProbe(options.config.dataDir, options.config.minFreeDiskMb);
  const jsonl = new FilesystemJsonlProcessor();
  const portAllocator = new NodePortAllocator();

  return {
    config: options.config,
    db: options.db,
    redis: options.redis ?? null,
    clock,
    storage,
    unitOfWork,
    gpuLease,
    runtime,
    jobQueue,
    disk,
    projects: new ProjectUseCases(ports.projects, clock),
    models: new ModelUseCases(ports.models, huggingFace, clock),
    datasets: new DatasetUseCases(ports.projects, ports.datasets, storage, jsonl, unitOfWork, clock),
    jobs: new JobUseCases(ports.projects, ports.jobs, unitOfWork, clock),
    training: new TrainingUseCases(
      ports.projects,
      ports.models,
      ports.datasets,
      ports.trainingRuns,
      ports.computeTargets,
      unitOfWork,
      clock,
    ),
    adapters: new AdapterUseCases(
      ports.projects,
      ports.adapters,
      storage,
      ports.models,
      ports.deployments,
      unitOfWork,
      clock,
    ),
    evaluations: new EvaluationUseCases(
      ports.projects,
      ports.adapters,
      ports.datasets,
      ports.evaluations,
      ports.computeTargets,
      storage,
      unitOfWork,
      clock,
    ),
    deployments: new DeploymentUseCases(
      ports.projects,
      ports.adapters,
      ports.deployments,
      gpuLease,
      runtime,
      portAllocator,
      unitOfWork,
      clock,
      options.config,
    ),
    agents: new AgentUseCases(unitOfWork, storage, clock),
    computeTargets,
    capabilities: new SystemCapabilitiesUseCases(computeTargets),
    maintenance: new MaintenanceUseCases(ports.jobs, storage, options.config, clock),
    health: new HealthUseCases(
      new PostgresHealthProbe(options.sql),
      new RedisHealthProbe(options.config.redisUrl),
      disk,
    ),
  };
}
