import type {
  CreateDeploymentRequest,
  Deployment,
  DeploymentChatRequest,
  DeploymentChatResponse,
  DeploymentConfig,
  DeploymentStartJobSpec,
  DeploymentStatus,
} from '@adapterlab/contracts';
import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../../config.js';
import type { AdapterRepository } from '../../domain/ports/adapter-repository.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { DeploymentRepository } from '../../domain/ports/deployment-repository.js';
import type { GpuLeasePort } from '../../domain/ports/gpu-lease.js';
import type { PortAllocator } from '../../domain/ports/port-allocator.js';
import type { ProjectRepository } from '../../domain/ports/project-repository.js';
import type { RuntimeProcessPort } from '../../domain/ports/runtime-process.js';
import type { UnitOfWork } from '../../domain/ports/unit-of-work.js';
import type { DeploymentRecord } from '../../domain/deployments/deployment-record.js';
import { requireProject } from '../../domain/shared/project-guard.js';
import { toIso } from '../../domain/shared/time.js';

export type SupervisorLogger = {
  info: (obj: object | string, msg?: string) => void;
  warn: (obj: object | string, msg?: string) => void;
  error: (obj: object | string, msg?: string) => void;
};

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

function mapDeployment(row: DeploymentRecord): Deployment {
  const endpointUrl = row.port && row.host ? `http://${row.host}:${row.port}` : null;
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

export class DeploymentUseCases {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly adapters: AdapterRepository,
    private readonly deployments: DeploymentRepository,
    private readonly gpuLease: GpuLeasePort,
    private readonly runtime: RuntimeProcessPort,
    private readonly ports: PortAllocator,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: Clock,
    private readonly config: AppConfig,
  ) {}

  async listDeployments(projectId: string): Promise<Deployment[]> {
    await requireProject(
      this.projects,
      projectId,
      (message) => new DeploymentValidationError(message),
    );
    const rows = await this.deployments.listByProject(projectId);
    return rows.map(mapDeployment);
  }

  async getDeployment(id: string): Promise<Deployment> {
    const row = await this.deployments.findById(id);
    if (!row) throw new DeploymentNotFoundError(id);
    return mapDeployment(row);
  }

  async createDeployment(
    log: SupervisorLogger,
    projectId: string,
    input: CreateDeploymentRequest,
  ): Promise<Deployment> {
    await requireProject(
      this.projects,
      projectId,
      (message) => new DeploymentValidationError(message),
    );
    if (this.config.inferenceHost !== '127.0.0.1') {
      throw new DeploymentValidationError('Inference host must be 127.0.0.1');
    }

    const existingLease = await this.gpuLease.get();
    if (existingLease?.ownerType === 'TRAINING') {
      throw new DeploymentValidationError(
        `GPU lease held by TRAINING ${existingLease.ownerId}. Stop training before deploying.`,
      );
    }

    const adapterVersion = await this.adapters.findReadyVersionInProject(
      input.adapterVersionId,
      projectId,
    );

    if (!adapterVersion || !adapterVersion.model) {
      throw new DeploymentValidationError(
        `Adapter version not found in project: ${input.adapterVersionId}`,
      );
    }
    if (adapterVersion.version.status !== 'READY') {
      throw new DeploymentValidationError(
        `Adapter version must be READY (status=${adapterVersion.version.status})`,
      );
    }

    const active = await this.deployments.findActiveInProject(projectId);
    if (active) {
      throw new DeploymentValidationError(
        `Project already has an active deployment (${active.id} status=${active.status}). Stop it first.`,
      );
    }

    const reservedPorts = new Set(await this.deployments.listReservedPorts());

    let port: number;
    try {
      port = await this.ports.allocate(
        this.config.inferenceHost,
        this.config.inferencePortStart,
        this.config.inferencePortEnd,
        reservedPorts,
      );
    } catch (error) {
      throw new DeploymentValidationError(error instanceof Error ? error.message : String(error));
    }

    const deploymentConfig = defaultConfig(input, '127.0.0.1');
    const deploymentId = randomUUID();
    const jobId = randomUUID();
    const now = this.clock.now();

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

    await this.unitOfWork.transaction(async (ports) => {
      await ports.jobs.insert({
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
      await ports.jobs.insertEvent({
        jobId,
        eventType: 'STATE_CHANGED',
        sequence: 1,
        payloadJson: { status: 'QUEUED', message: 'Deployment start queued', deploymentId },
      });
      await ports.deployments.insert({
        id: deploymentId,
        projectId,
        adapterVersionId: adapterVersion.version.id,
        status: 'QUEUED',
        host: '127.0.0.1',
        port,
        configJson: deploymentConfig,
        startJobId: jobId,
        createdAt: now,
        updatedAt: now,
      });
    });

    void this.runtime
      .start({
        deploymentId,
        jobId,
        host: '127.0.0.1',
        port,
        dataDir: this.config.dataDir,
        baseModelId: adapterVersion.model.modelId,
        baseRevision: adapterVersion.version.trainingManifestJson.baseModelRevision,
        adapterRootKey: adapterVersion.version.artifactManifestJson.rootStorageKey,
        dtype: deploymentConfig.dtype,
        corsOrigin: this.config.corsOrigin,
        leaseSeconds: this.config.gpuLeaseSeconds,
        healthPollMs: this.config.deploymentHealthPollMs,
        readyTimeoutMs: this.config.deploymentReadyTimeoutMs,
      })
      .catch(async (error: unknown) => {
        log.error({ err: error, deploymentId }, 'Deployment start failed');
      });

    return this.getDeployment(deploymentId);
  }

  async stopDeployment(log: SupervisorLogger, id: string): Promise<Deployment> {
    const row = await this.deployments.findById(id);
    if (!row) throw new DeploymentNotFoundError(id);
    if (['STOPPED', 'FAILED'].includes(row.status)) {
      return mapDeployment(row);
    }
    if (row.status === 'STOPPING') {
      return mapDeployment(row);
    }

    const stopJobId = randomUUID();
    const now = this.clock.now();
    await this.unitOfWork.transaction(async (ports) => {
      await ports.jobs.insert({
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
      await ports.jobs.insertEvent({
        jobId: stopJobId,
        eventType: 'STATE_CHANGED',
        sequence: 1,
        payloadJson: { status: 'QUEUED', message: 'Deployment stop requested' },
      });
      await ports.deployments.update(row.id, { stopJobId, status: 'STOPPING', updatedAt: now });
    });

    await this.runtime.stop({
      deploymentId: row.id,
      dataDir: this.config.dataDir,
      reason: 'User stop',
      stopJobId,
    });

    return this.getDeployment(id);
  }

  async chatCompletions(id: string, body: DeploymentChatRequest): Promise<DeploymentChatResponse> {
    const deployment = await this.getDeployment(id);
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
}
