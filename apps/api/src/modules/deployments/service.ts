import type {
  CreateDeploymentRequest,
  Deployment,
  DeploymentChatRequest,
  DeploymentChatResponse,
  DeploymentConfig,
  DeploymentStartJobSpec,
  DeploymentStatus,
} from '@adapterlab/contracts';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../../config.js';
import type { AppDatabase } from '../../db/client.js';
import {
  adapterVersions,
  adapters,
  baseModels,
  deployments,
  jobEvents,
  jobs,
  projects,
  type DeploymentRow,
} from '../../db/schema/index.js';
import { getGpuLease } from './gpu-lease.js';
import { allocatePort } from './ports.js';
import {
  startRuntimeProcess,
  stopRuntimeProcess,
  type SupervisorLogger,
} from './supervisor.js';

const ACTIVE_STATUSES = ['QUEUED', 'STARTING', 'RUNNING', 'UNHEALTHY', 'STOPPING'] as const;

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export class DeploymentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeploymentValidationError';
  }
}

export class DeploymentNotFoundError extends Error {
  constructor(id: string) {
    super(`Deployment not found: ${id}`);
    this.name = 'DeploymentNotFoundError';
  }
}

function mapDeployment(row: DeploymentRow): Deployment {
  const endpointUrl =
    row.port && row.host ? `http://${row.host}:${row.port}` : null;
  return {
    id: row.id,
    projectId: row.projectId,
    adapterVersionId: row.adapterVersionId,
    runtime: 'TRANSFORMERS_PEFT',
    status: row.status as DeploymentStatus,
    host: row.host,
    port: row.port ?? null,
    processId: row.processId ?? null,
    endpointUrl,
    config: row.configJson,
    health: row.healthJson,
    startJobId: row.startJobId ?? null,
    stopJobId: row.stopJobId ?? null,
    startedAt: toIso(row.startedAt),
    stoppedAt: toIso(row.stoppedAt),
    failureCode: row.failureCode ?? null,
    failureMessage: row.failureMessage ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function defaultConfig(input: CreateDeploymentRequest, host: '127.0.0.1'): DeploymentConfig {
  return {
    schemaVersion: 1,
    runtime: 'TRANSFORMERS_PEFT',
    host,
    maxNewTokens: input.maxNewTokens ?? 128,
    temperature: input.temperature ?? 0.7,
    topP: input.topP ?? 0.9,
    dtype: input.dtype ?? 'auto',
    trustRemoteCode: false,
  };
}

async function requireProject(db: AppDatabase, projectId: string): Promise<void> {
  const [row] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!row) {
    throw new DeploymentValidationError(`Project not found: ${projectId}`);
  }
}

export async function listDeployments(db: AppDatabase, projectId: string): Promise<Deployment[]> {
  await requireProject(db, projectId);
  const rows = await db
    .select()
    .from(deployments)
    .where(eq(deployments.projectId, projectId))
    .orderBy(desc(deployments.createdAt))
    .limit(100);
  return rows.map(mapDeployment);
}

export async function getDeployment(db: AppDatabase, id: string): Promise<Deployment> {
  const [row] = await db.select().from(deployments).where(eq(deployments.id, id)).limit(1);
  if (!row) throw new DeploymentNotFoundError(id);
  return mapDeployment(row);
}

export async function createDeployment(
  db: AppDatabase,
  config: AppConfig,
  log: SupervisorLogger,
  projectId: string,
  input: CreateDeploymentRequest,
): Promise<Deployment> {
  await requireProject(db, projectId);
  if (config.inferenceHost !== '127.0.0.1') {
    throw new DeploymentValidationError('Inference host must be 127.0.0.1');
  }

  const existingLease = await getGpuLease(config.dataDir);
  if (existingLease?.ownerType === 'TRAINING') {
    throw new DeploymentValidationError(
      `GPU lease held by TRAINING ${existingLease.ownerId}. Stop training before deploying.`,
    );
  }

  const [adapterVersion] = await db
    .select({
      version: adapterVersions,
      adapter: adapters,
      model: baseModels,
    })
    .from(adapterVersions)
    .innerJoin(adapters, eq(adapters.id, adapterVersions.adapterId))
    .innerJoin(baseModels, eq(baseModels.id, adapterVersions.baseModelId))
    .where(
      and(eq(adapterVersions.id, input.adapterVersionId), eq(adapters.projectId, projectId)),
    )
    .limit(1);

  if (!adapterVersion) {
    throw new DeploymentValidationError(
      `Adapter version not found in project: ${input.adapterVersionId}`,
    );
  }
  if (adapterVersion.version.status !== 'READY') {
    throw new DeploymentValidationError(
      `Adapter version must be READY (status=${adapterVersion.version.status})`,
    );
  }

  const active = await db
    .select({ id: deployments.id, status: deployments.status })
    .from(deployments)
    .where(
      and(
        eq(deployments.projectId, projectId),
        inArray(deployments.status, [...ACTIVE_STATUSES]),
      ),
    )
    .limit(1);
  if (active[0]) {
    throw new DeploymentValidationError(
      `Project already has an active deployment (${active[0].id} status=${active[0].status}). Stop it first.`,
    );
  }

  const reservedPorts = new Set(
    (
      await db
        .select({ port: deployments.port })
        .from(deployments)
        .where(inArray(deployments.status, [...ACTIVE_STATUSES]))
    )
      .map((row) => row.port)
      .filter((port): port is number => typeof port === 'number'),
  );

  let port: number;
  try {
    port = await allocatePort(
      config.inferenceHost,
      config.inferencePortStart,
      config.inferencePortEnd,
      reservedPorts,
    );
  } catch (error) {
    throw new DeploymentValidationError(error instanceof Error ? error.message : String(error));
  }

  const deploymentConfig = defaultConfig(input, '127.0.0.1');
  const deploymentId = randomUUID();
  const jobId = randomUUID();
  const now = new Date();

  const jobSpec: DeploymentStartJobSpec = {
    schemaVersion: 1,
    kind: 'DEPLOYMENT_START',
    jobId,
    projectId,
    deploymentId,
    adapterVersionId: adapterVersion.version.id,
    baseModel: {
      id: adapterVersion.model.id,
      provider: 'HUGGING_FACE',
      modelId: adapterVersion.model.modelId,
      revision: adapterVersion.version.trainingManifestJson.baseModelRevision,
      trustRemoteCode: false,
    },
    adapter: {
      adapterId: adapterVersion.adapter.id,
      adapterVersionId: adapterVersion.version.id,
      rootStorageKey: adapterVersion.version.artifactManifestJson.rootStorageKey,
    },
    endpoint: {
      host: '127.0.0.1',
      port,
    },
    config: deploymentConfig,
  };

  await db.transaction(async (tx) => {
    await tx.insert(jobs).values({
      id: jobId,
      projectId,
      kind: 'DEPLOYMENT_START',
      status: 'QUEUED',
      payloadJson: jobSpec,
      schemaVersion: 1,
      attempt: 0,
      maxAttempts: 1,
      idempotencyKey: `deployment-start:${deploymentId}`,
      deploymentId,
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(jobEvents).values({
      jobId,
      eventType: 'STATE_CHANGED',
      sequence: 1,
      payloadJson: { status: 'QUEUED', message: 'Deployment start queued', deploymentId },
    });
    // No Redis outbox: the Node deployment supervisor owns process lifecycle.
    await tx.insert(deployments).values({
      id: deploymentId,
      projectId,
      adapterVersionId: adapterVersion.version.id,
      runtime: 'TRANSFORMERS_PEFT',
      status: 'QUEUED',
      host: '127.0.0.1',
      port,
      processId: null,
      configJson: deploymentConfig,
      healthJson: null,
      startJobId: jobId,
      createdAt: now,
      updatedAt: now,
    });
  });

  // Node supervisor owns the process lifecycle (not the ML worker).
  void startRuntimeProcess(db, log, {
    deploymentId,
    jobId,
    host: '127.0.0.1',
    port,
    dataDir: config.dataDir,
    baseModelId: adapterVersion.model.modelId,
    baseRevision: adapterVersion.version.trainingManifestJson.baseModelRevision,
    adapterRootKey: adapterVersion.version.artifactManifestJson.rootStorageKey,
    dtype: deploymentConfig.dtype,
    corsOrigin: config.corsOrigin,
    leaseSeconds: config.gpuLeaseSeconds,
    healthPollMs: config.deploymentHealthPollMs,
    readyTimeoutMs: config.deploymentReadyTimeoutMs,
  }).catch(async (error: unknown) => {
    log.error({ err: error, deploymentId }, 'Deployment start failed');
  });

  return getDeployment(db, deploymentId);
}

export async function stopDeployment(
  db: AppDatabase,
  config: AppConfig,
  log: SupervisorLogger,
  id: string,
): Promise<Deployment> {
  const [row] = await db.select().from(deployments).where(eq(deployments.id, id)).limit(1);
  if (!row) throw new DeploymentNotFoundError(id);
  if (['STOPPED', 'FAILED'].includes(row.status)) {
    return mapDeployment(row);
  }
  if (row.status === 'STOPPING') {
    return mapDeployment(row);
  }

  const stopJobId = randomUUID();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.insert(jobs).values({
      id: stopJobId,
      projectId: row.projectId,
      kind: 'DEPLOYMENT_STOP',
      status: 'QUEUED',
      payloadJson: {
        schemaVersion: 1,
        kind: 'DEPLOYMENT_STOP',
        jobId: stopJobId,
        projectId: row.projectId,
        deploymentId: row.id,
      },
      schemaVersion: 1,
      attempt: 0,
      maxAttempts: 1,
      idempotencyKey: `deployment-stop:${row.id}:${now.toISOString()}`,
      deploymentId: row.id,
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(jobEvents).values({
      jobId: stopJobId,
      eventType: 'STATE_CHANGED',
      sequence: 1,
      payloadJson: { status: 'QUEUED', message: 'Deployment stop requested' },
    });
    await tx
      .update(deployments)
      .set({ stopJobId, status: 'STOPPING', updatedAt: now })
      .where(eq(deployments.id, row.id));
  });

  await stopRuntimeProcess(db, log, {
    deploymentId: row.id,
    dataDir: config.dataDir,
    reason: 'User stop',
    stopJobId,
  });

  return getDeployment(db, id);
}

export async function chatCompletions(
  db: AppDatabase,
  id: string,
  body: DeploymentChatRequest,
): Promise<DeploymentChatResponse> {
  const deployment = await getDeployment(db, id);
  if (deployment.status !== 'RUNNING' && deployment.status !== 'UNHEALTHY') {
    throw new DeploymentValidationError(
      `Deployment must be RUNNING to chat (status=${deployment.status})`,
    );
  }
  if (!deployment.port) {
    throw new DeploymentValidationError('Deployment has no allocated port');
  }

  const url = `http://${deployment.host}:${deployment.port}/v1/chat/completions`;
  const upstream = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `adapterlab:${deployment.adapterVersionId}`,
      messages: body.messages,
      max_tokens: body.maxTokens ?? deployment.config.maxNewTokens,
      temperature: body.temperature ?? deployment.config.temperature,
      top_p: body.topP ?? deployment.config.topP,
      stream: false,
    }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!upstream.ok) {
    const text = await upstream.text();
    throw new DeploymentValidationError(
      `Inference runtime error (${upstream.status}): ${text.slice(0, 500)}`,
    );
  }

  const raw = (await upstream.json()) as {
    id: string;
    object: string;
    created: number;
    model: string;
    choices: Array<{
      index: number;
      message: { role: 'assistant' | 'user' | 'system'; content: string };
      finish_reason?: string | null;
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };

  const choice = raw.choices?.[0];
  if (!choice) {
    throw new DeploymentValidationError('Inference runtime returned no choices');
  }

  return {
    id: raw.id,
    object: 'chat.completion',
    created: raw.created,
    model: raw.model,
    choices: [
      {
        index: choice.index,
        message: {
          role: choice.message.role,
          content: choice.message.content,
        },
        finishReason: choice.finish_reason ?? null,
      },
    ],
    usage: {
      promptTokens: raw.usage?.prompt_tokens ?? 0,
      completionTokens: raw.usage?.completion_tokens ?? 0,
      totalTokens: raw.usage?.total_tokens ?? 0,
    },
  };
}
