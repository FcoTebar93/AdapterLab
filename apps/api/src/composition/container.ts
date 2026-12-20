import type { Redis } from 'ioredis';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/client.js';
import { LocalFilesystemArtifactStorage } from '../adapters/storage/local-filesystem-artifact-storage.js';
import { DrizzleBaseModelRepository } from '../adapters/persistence/drizzle/base-model-repository.js';
import { DrizzleProjectRepository } from '../adapters/persistence/drizzle/project-repository.js';
import { ModelUseCases } from '../application/models/model-use-cases.js';
import { ProjectUseCases } from '../application/projects/project-use-cases.js';
import { SystemClock, type Clock } from '../domain/ports/clock.js';
import type { ArtifactStorage } from '../domain/ports/artifact-storage.js';
import { HuggingFaceClient } from '../modules/models/huggingface.js';

export type AppContainer = {
  config: AppConfig;
  db: AppDatabase;
  redis: Redis | null;
  clock: Clock;
  storage: ArtifactStorage;
  projects: ProjectUseCases;
  models: ModelUseCases;
};

export function createContainer(options: {
  config: AppConfig;
  db: AppDatabase;
  redis?: Redis | null;
  clock?: Clock;
  storage?: ArtifactStorage;
  huggingFace?: HuggingFaceClient;
}): AppContainer {
  const clock = options.clock ?? new SystemClock();
  const storage = options.storage ?? new LocalFilesystemArtifactStorage(options.config.dataDir);
  const projectRepository = new DrizzleProjectRepository(options.db);
  const modelRepository = new DrizzleBaseModelRepository(options.db);
  const huggingFace =
    options.huggingFace ??
    new HuggingFaceClient({
      token: options.config.hfToken,
    });

  return {
    config: options.config,
    db: options.db,
    redis: options.redis ?? null,
    clock,
    storage,
    projects: new ProjectUseCases(projectRepository, clock),
    models: new ModelUseCases(modelRepository, huggingFace, clock),
  };
}
