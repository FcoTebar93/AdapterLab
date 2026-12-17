import type {
  AgentHeartbeatRequest,
  AgentJobSummary,
  AgentRegisterAdapterRequest,
  AgentRegisterAdapterResponse,
  AgentTrainingRunUpdate,
  ArtifactGrant,
  ComputeTarget,
  CreateArtifactGrantRequest,
  RegisterRemoteAgentRequest,
  RegisterRemoteAgentResponse,
} from '@adapterlab/contracts';
import { and, asc, desc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createHash, randomUUID } from 'node:crypto';
import type { AppDatabase } from '../../db/client.js';
import {
  adapterVersions,
  adapters,
  artifactGrants,
  artifacts,
  computeTargets,
  jobEvents,
  jobMetrics,
  jobs,
  projects,
  trainingRuns,
  type ComputeTargetRow,
  type JobRow,
} from '../../db/schema/index.js';
import { LocalFilesystemArtifactStorage } from '../../storage/artifact-storage.js';
import { generateAgentToken, generateTransferToken, hashToken } from './tokens.js';

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export class AgentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentValidationError';
  }
}

export class AgentAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentAuthError';
  }
}

export function mapComputeTargetFull(row: ComputeTargetRow): ComputeTarget {
  return {
    id: row.id,
    projectId: row.projectId ?? null,
    name: row.name,
    providerType: row.providerType === 'REMOTE_AGENT' ? 'REMOTE_AGENT' : 'LOCAL',
    status: row.status as ComputeTarget['status'],
    capabilities: row.capabilitiesJson ?? {},
    tokenPrefix: row.tokenPrefix ?? null,
    lastHeartbeatAt: toIso(row.lastHeartbeatAt),
    revokedAt: toIso(row.revokedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapJobSummary(row: JobRow): AgentJobSummary {
  return {
    id: row.id,
    projectId: row.projectId,
    kind: row.kind,
    status: row.status,
    schemaVersion: row.schemaVersion,
    payload: row.payloadJson as Record<string, unknown>,
    attempt: row.attempt,
    maxAttempts: row.maxAttempts,
    leaseExpiresAt: toIso(row.leaseExpiresAt),
  };
}

export async function listComputeTargets(db: AppDatabase): Promise<ComputeTarget[]> {
  const rows = await db.select().from(computeTargets).orderBy(desc(computeTargets.createdAt));
  return rows.map(mapComputeTargetFull);
}

export async function registerRemoteAgent(
  db: AppDatabase,
  input: RegisterRemoteAgentRequest,
): Promise<RegisterRemoteAgentResponse> {
  const name = input.name.trim();
  if (!name) throw new AgentValidationError('Agent name is required');
  if (input.projectId) {
    const [project] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, input.projectId))
      .limit(1);
    if (!project) throw new AgentValidationError(`Project not found: ${input.projectId}`);
  }

  const token = generateAgentToken();
  const now = new Date();
  const [row] = await db
    .insert(computeTargets)
    .values({
      id: randomUUID(),
      projectId: input.projectId ?? null,
      name,
      providerType: 'REMOTE_AGENT',
      status: 'OFFLINE',
      capabilitiesJson: {},
      agentTokenHash: token.hash,
      tokenPrefix: token.prefix,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  if (!row) throw new Error('Failed to register remote agent');
  return { computeTarget: mapComputeTargetFull(row), agentToken: token.raw };
}

export async function revokeRemoteAgent(db: AppDatabase, id: string): Promise<ComputeTarget> {
  const [row] = await db.select().from(computeTargets).where(eq(computeTargets.id, id)).limit(1);
  if (!row) throw new AgentValidationError(`Compute target not found: ${id}`);
  if (row.providerType !== 'REMOTE_AGENT') {
    throw new AgentValidationError('Only REMOTE_AGENT targets can be revoked');
  }
  const now = new Date();
  const [updated] = await db
    .update(computeTargets)
    .set({
      status: 'REVOKED',
      revokedAt: now,
      agentTokenHash: null,
      updatedAt: now,
    })
    .where(eq(computeTargets.id, id))
    .returning();
  if (!updated) throw new Error('Failed to revoke agent');
  return mapComputeTargetFull(updated);
}

export async function authenticateAgent(
  db: AppDatabase,
  authorizationHeader: string | undefined,
): Promise<ComputeTargetRow> {
  if (!authorizationHeader?.startsWith('Bearer ')) {
    throw new AgentAuthError('Missing Bearer agent token');
  }
  const raw = authorizationHeader.slice('Bearer '.length).trim();
  if (!raw) throw new AgentAuthError('Empty agent token');
  const digest = hashToken(raw);
  const [row] = await db
    .select()
    .from(computeTargets)
    .where(
      and(
        eq(computeTargets.providerType, 'REMOTE_AGENT'),
        eq(computeTargets.agentTokenHash, digest),
        isNull(computeTargets.revokedAt),
      ),
    )
    .limit(1);
  if (!row) throw new AgentAuthError('Invalid or revoked agent token');
  return row;
}

export async function agentHeartbeat(
  db: AppDatabase,
  agent: ComputeTargetRow,
  input: AgentHeartbeatRequest,
  staleJobLeaseSeconds: number,
): Promise<{ computeTarget: ComputeTarget; serverTime: string }> {
  const now = new Date();
  const status = input.status ?? 'AVAILABLE';

  // If the agent went silent while owning a job, do not auto-succeed; mark lease expired for reclaim.
  if (status === 'OFFLINE' || status === 'AVAILABLE') {
    await db
      .update(jobs)
      .set({
        leaseExpiresAt: new Date(now.getTime() - 1000),
        updatedAt: now,
      })
      .where(
        and(
          eq(jobs.computeTargetId, agent.id),
          eq(jobs.workerId, `agent:${agent.id}`),
          sql`${jobs.status} not in ('SUCCEEDED', 'FAILED', 'CANCELLED')`,
          lt(jobs.heartbeatAt, new Date(now.getTime() - staleJobLeaseSeconds * 1000)),
        ),
      );
  }

  const [updated] = await db
    .update(computeTargets)
    .set({
      status,
      capabilitiesJson: input.capabilities,
      lastHeartbeatAt: now,
      updatedAt: now,
    })
    .where(eq(computeTargets.id, agent.id))
    .returning();

  if (!updated) throw new Error('Failed to update agent heartbeat');
  return { computeTarget: mapComputeTargetFull(updated), serverTime: now.toISOString() };
}

export async function claimNextAgentJob(
  db: AppDatabase,
  agent: ComputeTargetRow,
  leaseSeconds: number,
): Promise<AgentJobSummary | null> {
  if (agent.status === 'REVOKED' || agent.revokedAt) {
    throw new AgentAuthError('Agent is revoked');
  }
  const now = new Date();
  const lease = new Date(now.getTime() + leaseSeconds * 1000);
  const workerId = `agent:${agent.id}`;

  const candidates = await db
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.computeTargetId, agent.id),
        or(
          eq(jobs.status, 'QUEUED'),
          and(
            sql`${jobs.status} in ('PREPARING', 'RUNNING', 'FINALIZING')`,
            or(isNull(jobs.leaseExpiresAt), lt(jobs.leaseExpiresAt, now)),
          ),
        ),
      ),
    )
    .orderBy(asc(jobs.createdAt))
    .limit(5);

  for (const candidate of candidates) {
    if (candidate.attempt >= candidate.maxAttempts && candidate.status !== 'QUEUED') {
      continue;
    }
    const [claimed] = await db
      .update(jobs)
      .set({
        status: candidate.status === 'QUEUED' ? 'PREPARING' : candidate.status,
        workerId,
        attempt: candidate.status === 'QUEUED' ? candidate.attempt + 1 : candidate.attempt,
        heartbeatAt: now,
        leaseExpiresAt: lease,
        startedAt: candidate.startedAt ?? now,
        updatedAt: now,
      })
      .where(
        and(
          eq(jobs.id, candidate.id),
          eq(jobs.status, candidate.status),
          or(
            isNull(jobs.workerId),
            eq(jobs.workerId, workerId),
            isNull(jobs.leaseExpiresAt),
            lt(jobs.leaseExpiresAt, now),
          ),
        ),
      )
      .returning();

    if (claimed) {
      await db
        .update(computeTargets)
        .set({ status: 'BUSY', updatedAt: now, lastHeartbeatAt: now })
        .where(eq(computeTargets.id, agent.id));
      return mapJobSummary(claimed);
    }
  }
  return null;
}

export async function updateAgentJobStatus(
  db: AppDatabase,
  agent: ComputeTargetRow,
  jobId: string,
  status: string,
  errorCode?: string | null,
  errorMessage?: string | null,
): Promise<AgentJobSummary> {
  const job = await requireAgentJob(db, agent, jobId);
  const now = new Date();
  const terminal = ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(status);
  const [updated] = await db
    .update(jobs)
    .set({
      status,
      errorCode: errorCode ?? job.errorCode,
      errorMessage: errorMessage ?? job.errorMessage,
      finishedAt: terminal ? now : job.finishedAt,
      leaseExpiresAt: terminal ? null : job.leaseExpiresAt,
      heartbeatAt: now,
      updatedAt: now,
    })
    .where(eq(jobs.id, jobId))
    .returning();
  if (!updated) throw new Error('Failed to update job status');

  const events = await db.select({ sequence: jobEvents.sequence }).from(jobEvents).where(eq(jobEvents.jobId, jobId));
  const next = events.reduce((max, item) => Math.max(max, item.sequence), 0) + 1;
  await db.insert(jobEvents).values({
    jobId,
    eventType: 'STATE_CHANGED',
    sequence: next,
    payloadJson: { status, errorCode: errorCode ?? null, errorMessage: errorMessage ?? null },
  });

  if (terminal) {
    await db
      .update(computeTargets)
      .set({ status: 'AVAILABLE', updatedAt: now, lastHeartbeatAt: now })
      .where(eq(computeTargets.id, agent.id));
  }
  return mapJobSummary(updated);
}

export async function appendAgentJobEvent(
  db: AppDatabase,
  agent: ComputeTargetRow,
  jobId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await requireAgentJob(db, agent, jobId);
  const events = await db.select({ sequence: jobEvents.sequence }).from(jobEvents).where(eq(jobEvents.jobId, jobId));
  const next = events.reduce((max, item) => Math.max(max, item.sequence), 0) + 1;
  await db.insert(jobEvents).values({
    jobId,
    eventType,
    sequence: next,
    payloadJson: payload,
  });
  await db
    .update(jobs)
    .set({ heartbeatAt: new Date(), updatedAt: new Date() })
    .where(eq(jobs.id, jobId));
}

export async function appendAgentMetric(
  db: AppDatabase,
  agent: ComputeTargetRow,
  jobId: string,
  metricName: string,
  metricValue: number,
  step?: number | null,
  epoch?: number | null,
): Promise<void> {
  await requireAgentJob(db, agent, jobId);
  await db.insert(jobMetrics).values({
    jobId,
    metricName,
    metricValue,
    step: step ?? null,
    epoch: epoch ?? null,
  });
}

export async function updateAgentTrainingRun(
  db: AppDatabase,
  agent: ComputeTargetRow,
  trainingRunId: string,
  input: AgentTrainingRunUpdate,
): Promise<void> {
  const [run] = await db.select().from(trainingRuns).where(eq(trainingRuns.id, trainingRunId)).limit(1);
  if (!run) throw new AgentValidationError(`Training run not found: ${trainingRunId}`);
  if (!run.jobId) throw new AgentValidationError('Training run has no job');
  await requireAgentJob(db, agent, run.jobId);

  const now = new Date();
  await db
    .update(trainingRuns)
    .set({
      status: input.status,
      environmentJson:
        input.environment === undefined
          ? run.environmentJson
          : (input.environment as typeof run.environmentJson),
      failureCode: input.failureCode ?? run.failureCode,
      failureMessage: input.failureMessage ?? run.failureMessage,
      startedAt: input.started ? (run.startedAt ?? now) : run.startedAt,
      finishedAt: input.finished ? now : run.finishedAt,
      updatedAt: now,
    })
    .where(eq(trainingRuns.id, trainingRunId));
}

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

  // Least privilege: storage key must belong to the job's project prefix.
  const projectPrefix = `projects/${job.projectId}/`;
  if (!input.storageKey.startsWith(projectPrefix)) {
    throw new AgentValidationError('storageKey is outside the job project scope');
  }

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
  dataDir: string,
  rawToken: string,
): Promise<{ stream: NodeJS.ReadableStream; storageKey: string; sizeBytes: number }> {
  const { grant } = await resolveArtifactGrant(db, rawToken);
  if (grant.direction !== 'DOWNLOAD') {
    throw new AgentValidationError('Grant is not a DOWNLOAD grant');
  }
  const storage = new LocalFilesystemArtifactStorage(dataDir);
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
  dataDir: string,
  rawToken: string,
  source: NodeJS.ReadableStream,
): Promise<{ storageKey: string; checksumSha256: string; sizeBytes: number }> {
  const { grant } = await resolveArtifactGrant(db, rawToken);
  if (grant.direction !== 'UPLOAD') {
    throw new AgentValidationError('Grant is not an UPLOAD grant');
  }
  const storage = new LocalFilesystemArtifactStorage(dataDir);
  const absolute = storage.absolutePathFor(grant.storageKey);
  await mkdir(dirname(absolute), { recursive: true });
  const tempPath = `${absolute}.${randomUUID()}.tmp`;
  const hash = createHash('sha256');
  let sizeBytes = 0;

  await pipeline(
    source as import('node:stream').Readable,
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

export async function registerAdapterFromAgent(
  db: AppDatabase,
  agent: ComputeTargetRow,
  dataDir: string,
  input: AgentRegisterAdapterRequest,
): Promise<AgentRegisterAdapterResponse> {
  await requireAgentJob(db, agent, input.jobId);
  const storage = new LocalFilesystemArtifactStorage(dataDir);
  const stagingRoot = storage.absolutePathFor(input.stagingRootKey);

  // Verify uploaded files exist and match checksums.
  for (const file of input.artifactFiles) {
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
  const { cp } = await import('node:fs/promises');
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

export async function markStaleRemoteAgents(db: AppDatabase, staleAfterMs: number): Promise<number> {
  const cutoff = new Date(Date.now() - staleAfterMs);
  const result = await db
    .update(computeTargets)
    .set({ status: 'OFFLINE', updatedAt: new Date() })
    .where(
      and(
        eq(computeTargets.providerType, 'REMOTE_AGENT'),
        isNull(computeTargets.revokedAt),
        sql`${computeTargets.status} in ('AVAILABLE', 'BUSY')`,
        or(isNull(computeTargets.lastHeartbeatAt), lt(computeTargets.lastHeartbeatAt, cutoff)),
      ),
    )
    .returning({ id: computeTargets.id });
  return result.length;
}

async function requireAgentJob(
  db: AppDatabase,
  agent: ComputeTargetRow,
  jobId: string,
): Promise<JobRow> {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) throw new AgentValidationError(`Job not found: ${jobId}`);
  if (job.computeTargetId !== agent.id) {
    throw new AgentAuthError('Job is not assigned to this agent');
  }
  return job;
}
