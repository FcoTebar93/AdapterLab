import type { AgentRegisterAdapterRequest, AgentRegisterAdapterResponse } from '@adapterlab/contracts';
import { eq } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { AppDatabase } from '../../db/client.js';
import {
  adapterVersions,
  adapters,
  artifacts,
  trainingRuns,
  type ComputeTargetRow,
} from '../../db/schema/index.js';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import { AgentValidationError, requireAgentJob } from './agent-shared.js';

async function assertUploadedArtifactsMatchChecksums(
  stagingRoot: string,
  files: AgentRegisterAdapterRequest['artifactFiles'],
): Promise<void> {
  for (const file of files) {
    const absolute = join(stagingRoot, file.relativePath);
    const stream = createReadStream(absolute);
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of stream) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      hash.update(buffer);
    }
    const digest = hash.digest('hex');
    if (digest !== file.checksumSha256 || size !== file.sizeBytes) {
      throw new AgentValidationError(`Checksum/size mismatch for ${file.relativePath}`);
    }
  }
}

export async function registerAdapterFromAgent(
  db: AppDatabase,
  agent: ComputeTargetRow,
  storage: ArtifactStorage,
  input: AgentRegisterAdapterRequest,
): Promise<AgentRegisterAdapterResponse> {
  await requireAgentJob(db, agent, input.jobId);
  const stagingRoot = storage.absolutePathFor(input.stagingRootKey);

  await assertUploadedArtifactsMatchChecksums(stagingRoot, input.artifactFiles);

  const now = new Date();
  const [existing] = await db
    .select()
    .from(adapterVersions)
    .where(eq(adapterVersions.trainingRunId, input.trainingRunId))
    .limit(1);
  if (existing) {
    return {
      adapterId: existing.adapterId,
      adapterVersionId: existing.id,
      versionNumber: existing.versionNumber,
      totalBytes: existing.totalBytes,
      rootStorageKey: existing.artifactManifestJson.rootStorageKey,
    };
  }

  const [run] = await db.select().from(trainingRuns).where(eq(trainingRuns.id, input.trainingRunId)).limit(1);
  if (!run) throw new AgentValidationError('Training run not found');

  let adapterId: string;
  const adapterRows = await db
    .select()
    .from(adapters)
    .where(eq(adapters.projectId, run.projectId));
  const adapterRow = adapterRows.find(
    (item) => item.name.toLowerCase() === input.adapterName.toLowerCase(),
  );
  if (adapterRow) {
    adapterId = adapterRow.id;
    await db
      .update(adapters)
      .set({ updatedAt: now, baseModelId: input.baseModelId })
      .where(eq(adapters.id, adapterId));
  } else {
    adapterId = randomUUID();
    await db.insert(adapters).values({
      id: adapterId,
      projectId: run.projectId,
      name: input.adapterName,
      description: null,
      baseModelId: input.baseModelId,
      createdAt: now,
      updatedAt: now,
    });
  }

  const versions = await db
    .select({ versionNumber: adapterVersions.versionNumber })
    .from(adapterVersions)
    .where(eq(adapterVersions.adapterId, adapterId));
  const versionNumber = versions.reduce((max, item) => Math.max(max, item.versionNumber), 0) + 1;
  const adapterVersionId = randomUUID();
  const rootStorageKey = `projects/${run.projectId}/adapters/${adapterId}/versions/${adapterVersionId}/adapter`;
  const dest = storage.absolutePathFor(rootStorageKey);
  await mkdir(dirname(dest), { recursive: true });
  await rm(dest, { recursive: true, force: true });
  await cp(stagingRoot, dest, { recursive: true });

  await db.insert(adapterVersions).values({
    id: adapterVersionId,
    adapterId,
    versionNumber,
    trainingRunId: input.trainingRunId,
    baseModelId: input.baseModelId,
    peftType: 'LORA',
    adapterConfigJson: input.peftConfig,
    trainingManifestJson: input.trainingManifest as never,
    artifactManifestJson: {
      files: input.artifactFiles,
      rootStorageKey,
    },
    status: 'READY',
    totalBytes: input.totalBytes,
    createdAt: now,
  });

  for (const file of input.artifactFiles) {
    await db.insert(artifacts).values({
      id: randomUUID(),
      projectId: run.projectId,
      ownerType: 'ADAPTER_VERSION',
      ownerId: adapterVersionId,
      kind: 'ADAPTER_FILE',
      storageKey: `${rootStorageKey}/${file.relativePath}`,
      filename: file.relativePath.split('/').pop() ?? file.relativePath,
      contentType: null,
      format: null,
      checksumSha256: file.checksumSha256,
      sizeBytes: file.sizeBytes,
      createdAt: now,
    });
  }

  return {
    adapterId,
    adapterVersionId,
    versionNumber,
    totalBytes: input.totalBytes,
    rootStorageKey,
  };
}
