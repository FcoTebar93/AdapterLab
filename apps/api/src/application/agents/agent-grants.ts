import type { ArtifactGrant, CreateArtifactGrantRequest } from '@adapterlab/contracts';
import { eq } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { AppDatabase } from '../../db/client.js';
import { artifactGrants, computeTargets, type ComputeTargetRow } from '../../db/schema/index.js';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import { generateTransferToken, hashToken } from '../../modules/agents/tokens.js';
import {
  AgentAuthError,
  AgentValidationError,
  assertStorageKeyBelongsToJobProject,
  requireAgentJob,
} from './agent-shared.js';

export async function createArtifactGrant(
  db: AppDatabase,
  agent: ComputeTargetRow,
  apiBaseUrl: string,
  input: CreateArtifactGrantRequest,
): Promise<ArtifactGrant> {
  const job = await requireAgentJob(db, agent, input.jobId);
  if (job.projectId && agent.projectId && job.projectId !== agent.projectId) {
    throw new AgentValidationError('Agent is not scoped to this job project');
  }

  assertStorageKeyBelongsToJobProject(job.projectId, input.storageKey);

  const token = generateTransferToken();
  const ttl = input.ttlSeconds ?? 900;
  const expiresAt = new Date(Date.now() + ttl * 1000);
  const id = randomUUID();
  await db.insert(artifactGrants).values({
    id,
    computeTargetId: agent.id,
    jobId: input.jobId,
    storageKey: input.storageKey,
    direction: input.direction,
    tokenHash: token.hash,
    expectedChecksumSha256: input.expectedChecksumSha256 ?? null,
    maxBytes: input.maxBytes ?? null,
    expiresAt,
  });

  return {
    id,
    jobId: input.jobId,
    storageKey: input.storageKey,
    direction: input.direction,
    expiresAt: expiresAt.toISOString(),
    transferUrl: `${apiBaseUrl.replace(/\/$/, '')}/api/v1/agent/artifacts/transfer/${token.raw}`,
    transferToken: token.raw,
    expectedChecksumSha256: input.expectedChecksumSha256 ?? null,
    maxBytes: input.maxBytes ?? null,
  };
}

export async function resolveArtifactGrant(
  db: AppDatabase,
  rawToken: string,
): Promise<{ grant: typeof artifactGrants.$inferSelect; agent: ComputeTargetRow }> {
  const digest = hashToken(rawToken);
  const [grant] = await db
    .select()
    .from(artifactGrants)
    .where(eq(artifactGrants.tokenHash, digest))
    .limit(1);
  if (!grant) throw new AgentAuthError('Invalid transfer token');
  if (grant.expiresAt.getTime() < Date.now()) {
    throw new AgentAuthError('Transfer token expired');
  }
  const [agent] = await db
    .select()
    .from(computeTargets)
    .where(eq(computeTargets.id, grant.computeTargetId))
    .limit(1);
  if (!agent || agent.revokedAt) throw new AgentAuthError('Agent revoked');
  return { grant, agent };
}

export async function downloadViaGrant(
  db: AppDatabase,
  storage: ArtifactStorage,
  rawToken: string,
): Promise<{ stream: NodeJS.ReadableStream; storageKey: string; sizeBytes: number }> {
  const { grant } = await resolveArtifactGrant(db, rawToken);
  if (grant.direction !== 'DOWNLOAD') {
    throw new AgentValidationError('Grant is not a DOWNLOAD grant');
  }
  const meta = await storage.stat(grant.storageKey);
  const stream = await storage.get(grant.storageKey);
  await db
    .update(artifactGrants)
    .set({ usedAt: new Date() })
    .where(eq(artifactGrants.id, grant.id));
  return { stream, storageKey: grant.storageKey, sizeBytes: meta.sizeBytes };
}

export async function uploadViaGrant(
  db: AppDatabase,
  storage: ArtifactStorage,
  rawToken: string,
  source: NodeJS.ReadableStream,
): Promise<{ storageKey: string; checksumSha256: string; sizeBytes: number }> {
  const { grant } = await resolveArtifactGrant(db, rawToken);
  if (grant.direction !== 'UPLOAD') {
    throw new AgentValidationError('Grant is not an UPLOAD grant');
  }
  const absolute = storage.absolutePathFor(grant.storageKey);
  await mkdir(dirname(absolute), { recursive: true });
  const tempPath = `${absolute}.${randomUUID()}.tmp`;
  const hash = createHash('sha256');
  let sizeBytes = 0;

  await pipeline(
    source as Readable,
    async function* (readable) {
      for await (const chunk of readable) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        sizeBytes += buffer.length;
        if (grant.maxBytes && sizeBytes > grant.maxBytes) {
          throw new AgentValidationError('Upload exceeds maxBytes');
        }
        hash.update(buffer);
        yield buffer;
      }
    },
    createWriteStream(tempPath),
  );

  const checksum = hash.digest('hex');
  if (grant.expectedChecksumSha256 && grant.expectedChecksumSha256 !== checksum) {
    await rm(tempPath, { force: true });
    throw new AgentValidationError('Upload checksum mismatch');
  }
  await rename(tempPath, absolute);
  await db
    .update(artifactGrants)
    .set({ usedAt: new Date() })
    .where(eq(artifactGrants.id, grant.id));
  return { storageKey: grant.storageKey, checksumSha256: checksum, sizeBytes };
}
