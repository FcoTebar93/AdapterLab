import type {
  AgentEvaluationRunUpdate,
  AgentHeartbeatRequest,
  AgentJobSummary,
  AgentRegisterAdapterRequest,
  AgentRegisterAdapterResponse,
  AgentRegisterEvaluationReportRequest,
  AgentRegisterEvaluationReportResponse,
  AgentTrainingRunUpdate,
  ArtifactGrant,
  ComputeTarget,
  CreateArtifactGrantRequest,
  EvaluationSummary,
  RegisterRemoteAgentRequest,
  RegisterRemoteAgentResponse,
} from '@adapterlab/contracts';
import { EvaluationSummarySchema } from '@adapterlab/contracts';
import { Value } from '@sinclair/typebox/value';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { ComputeTargetRecord } from '../../domain/compute/compute-target-record.js';
import type { UnitOfWork } from '../../domain/ports/unit-of-work.js';
import { generateAgentToken, generateTransferToken, hashToken } from '../../domain/agents/tokens.js';
import {
  AgentAuthError,
  AgentValidationError,
  assertStorageKeyBelongsToJobProject,
  mapComputeTargetFull,
  mapJobSummary,
  requireAgentJob,
} from './agent-shared.js';

async function expireStaleAgentJobLeases(
  unitOfWork: UnitOfWork,
  agentId: string,
  now: Date,
  staleJobLeaseSeconds: number,
): Promise<void> {
  await unitOfWork.ports.jobs.expireStaleAgentLeases(
    agentId,
    now,
    new Date(now.getTime() - staleJobLeaseSeconds * 1000),
  );
}

async function assertUploadedArtifactsMatchChecksums(
  storage: ArtifactStorage,
  stagingRoot: string,
  files: AgentRegisterAdapterRequest['artifactFiles'],
): Promise<void> {
  for (const file of files) {
    const absolute = join(stagingRoot, file.relativePath);
    const hashed = await storage.checksumLocalFile(absolute);
    if (hashed.checksum !== file.checksumSha256 || hashed.sizeBytes !== file.sizeBytes) {
      throw new AgentValidationError(`Checksum/size mismatch for ${file.relativePath}`);
    }
  }
}

export class AgentUseCases {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly storage: ArtifactStorage,
    private readonly clock: Clock,
  ) {}

  async listComputeTargets(): Promise<ComputeTarget[]> {
    const rows = await this.unitOfWork.ports.computeTargets.list();
    return rows.map(mapComputeTargetFull);
  }

  async registerRemoteAgent(input: RegisterRemoteAgentRequest): Promise<RegisterRemoteAgentResponse> {
    const name = input.name.trim();
    if (!name) throw new AgentValidationError('Agent name is required');
    if (input.projectId) {
      const exists = await this.unitOfWork.ports.projects.exists(input.projectId);
      if (!exists) throw new AgentValidationError(`Project not found: ${input.projectId}`);
    }

    const token = generateAgentToken();
    const now = this.clock.now();
    const row = await this.unitOfWork.ports.computeTargets.insertRemote({
      id: randomUUID(),
      projectId: input.projectId ?? null,
      name,
      agentTokenHash: token.hash,
      tokenPrefix: token.prefix,
      createdAt: now,
      updatedAt: now,
    });
    return { computeTarget: mapComputeTargetFull(row), agentToken: token.raw };
  }

  async revokeRemoteAgent(id: string): Promise<ComputeTarget> {
    const row = await this.unitOfWork.ports.computeTargets.findById(id);
    if (!row) throw new AgentValidationError(`Compute target not found: ${id}`);
    if (row.providerType !== 'REMOTE_AGENT') {
      throw new AgentValidationError('Only REMOTE_AGENT targets can be revoked');
    }
    const updated = await this.unitOfWork.ports.computeTargets.revoke(id, this.clock.now());
    if (!updated) throw new Error('Failed to revoke agent');
    return mapComputeTargetFull(updated);
  }

  async authenticateAgent(authorizationHeader: string | undefined): Promise<ComputeTargetRecord> {
    if (!authorizationHeader?.startsWith('Bearer ')) {
      throw new AgentAuthError('Missing Bearer agent token');
    }
    const raw = authorizationHeader.slice('Bearer '.length).trim();
    if (!raw) throw new AgentAuthError('Empty agent token');
    const digest = hashToken(raw);
    const row = await this.unitOfWork.ports.computeTargets.findByTokenHash(digest);
    if (!row) throw new AgentAuthError('Invalid or revoked agent token');
    return row;
  }

  async markStaleRemoteAgents(staleAfterMs: number): Promise<number> {
    const now = this.clock.now();
    const cutoff = new Date(now.getTime() - staleAfterMs);
    return this.unitOfWork.ports.computeTargets.markStale(cutoff, now);
  }

  async agentHeartbeat(
    agent: ComputeTargetRecord,
    input: AgentHeartbeatRequest,
    staleJobLeaseSeconds: number,
  ): Promise<{ computeTarget: ComputeTarget; serverTime: string }> {
    const now = this.clock.now();
    const status = input.status ?? 'AVAILABLE';

    if (status === 'OFFLINE' || status === 'AVAILABLE') {
      await expireStaleAgentJobLeases(this.unitOfWork, agent.id, now, staleJobLeaseSeconds);
    }

    const updated = await this.unitOfWork.ports.computeTargets.updateHeartbeat(agent.id, {
      status,
      capabilitiesJson: input.capabilities,
      lastHeartbeatAt: now,
      updatedAt: now,
    });

    if (!updated) throw new Error('Failed to update agent heartbeat');
    return { computeTarget: mapComputeTargetFull(updated), serverTime: now.toISOString() };
  }

  async claimNextAgentJob(
    agent: ComputeTargetRecord,
    leaseSeconds: number,
  ): Promise<AgentJobSummary | null> {
    if (agent.status === 'REVOKED' || agent.revokedAt) {
      throw new AgentAuthError('Agent is revoked');
    }
    const now = this.clock.now();
    const lease = new Date(now.getTime() + leaseSeconds * 1000);
    const workerId = `agent:${agent.id}`;

    const candidates = await this.unitOfWork.ports.jobs.listClaimCandidates(agent.id, now, 5);

    for (const candidate of candidates) {
      if (candidate.attempt >= candidate.maxAttempts && candidate.status !== 'QUEUED') {
        continue;
      }
      const claimed = await this.unitOfWork.ports.jobs.claimCandidate({
        jobId: candidate.id,
        currentStatus: candidate.status,
        workerId,
        now,
        leaseExpiresAt: lease,
        startedAt: candidate.startedAt,
        nextAttempt: candidate.status === 'QUEUED' ? candidate.attempt + 1 : candidate.attempt,
        nextStatus: candidate.status === 'QUEUED' ? 'PREPARING' : candidate.status,
      });

      if (claimed) {
        await this.unitOfWork.ports.computeTargets.markBusy(agent.id, now);
        return mapJobSummary(claimed);
      }
    }
    return null;
  }

  async updateAgentJobStatus(
    agent: ComputeTargetRecord,
    jobId: string,
    status: string,
    errorCode?: string | null,
    errorMessage?: string | null,
  ): Promise<AgentJobSummary> {
    const job = await requireAgentJob(this.unitOfWork.ports.jobs, agent, jobId);
    const now = this.clock.now();
    const terminal = ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(status);
    const updated = await this.unitOfWork.ports.jobs.update(jobId, {
      status,
      errorCode: errorCode ?? job.errorCode,
      errorMessage: errorMessage ?? job.errorMessage,
      finishedAt: terminal ? now : job.finishedAt,
      leaseExpiresAt: terminal ? null : job.leaseExpiresAt,
      heartbeatAt: now,
      updatedAt: now,
    });
    if (!updated) throw new Error('Failed to update job status');

    await this.unitOfWork.ports.jobs.insertEvent({
      jobId,
      eventType: 'STATE_CHANGED',
      sequence: await this.unitOfWork.ports.jobs.nextEventSequence(jobId),
      payloadJson: { status, errorCode: errorCode ?? null, errorMessage: errorMessage ?? null },
    });

    if (terminal) {
      await this.unitOfWork.ports.computeTargets.markAvailable(agent.id, now);
    }
    return mapJobSummary(updated);
  }

  async appendAgentJobEvent(
    agent: ComputeTargetRecord,
    jobId: string,
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await requireAgentJob(this.unitOfWork.ports.jobs, agent, jobId);
    await this.unitOfWork.ports.jobs.insertEvent({
      jobId,
      eventType,
      sequence: await this.unitOfWork.ports.jobs.nextEventSequence(jobId),
      payloadJson: payload,
    });
    await this.unitOfWork.ports.jobs.update(jobId, {
      heartbeatAt: this.clock.now(),
      updatedAt: this.clock.now(),
    });
  }

  async appendAgentMetric(
    agent: ComputeTargetRecord,
    jobId: string,
    metricName: string,
    metricValue: number,
    step?: number | null,
    epoch?: number | null,
  ): Promise<void> {
    await requireAgentJob(this.unitOfWork.ports.jobs, agent, jobId);
    await this.unitOfWork.ports.jobs.insertMetric({
      jobId,
      metricName,
      metricValue,
      step: step ?? null,
      epoch: epoch ?? null,
    });
  }

  async updateAgentTrainingRun(
    agent: ComputeTargetRecord,
    trainingRunId: string,
    input: AgentTrainingRunUpdate,
  ): Promise<void> {
    const run = await this.unitOfWork.ports.trainingRuns.findById(trainingRunId);
    if (!run) throw new AgentValidationError(`Training run not found: ${trainingRunId}`);
    if (!run.jobId) throw new AgentValidationError('Training run has no job');
    await requireAgentJob(this.unitOfWork.ports.jobs, agent, run.jobId);

    const now = this.clock.now();
    await this.unitOfWork.ports.trainingRuns.updateFromAgent(trainingRunId, {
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
    });
  }

  async createArtifactGrant(
    agent: ComputeTargetRecord,
    apiBaseUrl: string,
    input: CreateArtifactGrantRequest,
  ): Promise<ArtifactGrant> {
    const job = await requireAgentJob(this.unitOfWork.ports.jobs, agent, input.jobId);
    if (job.projectId && agent.projectId && job.projectId !== agent.projectId) {
      throw new AgentValidationError('Agent is not scoped to this job project');
    }

    assertStorageKeyBelongsToJobProject(job.projectId, input.storageKey);

    const token = generateTransferToken();
    const ttl = input.ttlSeconds ?? 900;
    const expiresAt = new Date(this.clock.now().getTime() + ttl * 1000);
    const id = randomUUID();
    await this.unitOfWork.ports.artifactGrants.insert({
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

  async resolveArtifactGrant(rawToken: string) {
    const digest = hashToken(rawToken);
    const grant = await this.unitOfWork.ports.artifactGrants.findByTokenHash(digest);
    if (!grant) throw new AgentAuthError('Invalid transfer token');
    if (grant.expiresAt.getTime() < this.clock.now().getTime()) {
      throw new AgentAuthError('Transfer token expired');
    }
    const agent = await this.unitOfWork.ports.computeTargets.findById(grant.computeTargetId);
    if (!agent || agent.revokedAt) throw new AgentAuthError('Agent revoked');
    return { grant, agent };
  }

  async downloadViaGrant(
    rawToken: string,
  ): Promise<{ stream: NodeJS.ReadableStream; storageKey: string; sizeBytes: number }> {
    const { grant } = await this.resolveArtifactGrant(rawToken);
    if (grant.direction !== 'DOWNLOAD') {
      throw new AgentValidationError('Grant is not a DOWNLOAD grant');
    }
    const meta = await this.storage.stat(grant.storageKey);
    const stream = await this.storage.get(grant.storageKey);
    await this.unitOfWork.ports.artifactGrants.markUsed(grant.id, this.clock.now());
    return { stream, storageKey: grant.storageKey, sizeBytes: meta.sizeBytes };
  }

  async uploadViaGrant(
    rawToken: string,
    source: NodeJS.ReadableStream,
  ): Promise<{ storageKey: string; checksumSha256: string; sizeBytes: number }> {
    const { grant } = await this.resolveArtifactGrant(rawToken);
    if (grant.direction !== 'UPLOAD') {
      throw new AgentValidationError('Grant is not an UPLOAD grant');
    }
    try {
      const stored = await this.storage.put(grant.storageKey, source as Readable, {
        maxBytes: grant.maxBytes,
        expectedChecksumSha256: grant.expectedChecksumSha256,
      });
      await this.unitOfWork.ports.artifactGrants.markUsed(grant.id, this.clock.now());
      return {
        storageKey: stored.key,
        checksumSha256: stored.checksumSha256,
        sizeBytes: stored.sizeBytes,
      };
    } catch (error) {
      if (error instanceof Error && error.message === 'Upload exceeds maxBytes') {
        throw new AgentValidationError('Upload exceeds maxBytes');
      }
      if (error instanceof Error && error.message === 'Upload checksum mismatch') {
        throw new AgentValidationError('Upload checksum mismatch');
      }
      throw error;
    }
  }

  async registerAdapterFromAgent(
    agent: ComputeTargetRecord,
    input: AgentRegisterAdapterRequest,
  ): Promise<AgentRegisterAdapterResponse> {
    await requireAgentJob(this.unitOfWork.ports.jobs, agent, input.jobId);
    const stagingRoot = this.storage.absolutePathFor(input.stagingRootKey);

    await assertUploadedArtifactsMatchChecksums(this.storage, stagingRoot, input.artifactFiles);

    const now = this.clock.now();
    const existing = await this.unitOfWork.ports.adapters.findVersionByTrainingRunId(input.trainingRunId);
    if (existing) {
      return {
        adapterId: existing.adapterId,
        adapterVersionId: existing.id,
        versionNumber: existing.versionNumber,
        totalBytes: existing.totalBytes,
        rootStorageKey: existing.artifactManifestJson.rootStorageKey,
      };
    }

    const run = await this.unitOfWork.ports.trainingRuns.findById(input.trainingRunId);
    if (!run) throw new AgentValidationError('Training run not found');

    let adapterId: string;
    const adapterRows = await this.unitOfWork.ports.adapters.listByProjectRaw(run.projectId);
    const adapterRow = adapterRows.find(
      (item) => item.name.toLowerCase() === input.adapterName.toLowerCase(),
    );
    if (adapterRow) {
      adapterId = adapterRow.id;
      await this.unitOfWork.ports.adapters.touch(adapterId, now, input.baseModelId);
    } else {
      adapterId = randomUUID();
      await this.unitOfWork.ports.adapters.insert({
        id: adapterId,
        projectId: run.projectId,
        name: input.adapterName,
        description: null,
        baseModelId: input.baseModelId,
        createdAt: now,
        updatedAt: now,
      });
    }

    const versionNumber = await this.unitOfWork.ports.adapters.nextVersionNumber(adapterId);
    const adapterVersionId = randomUUID();
    const rootStorageKey = `projects/${run.projectId}/adapters/${adapterId}/versions/${adapterVersionId}/adapter`;
    await this.storage.copyTree(stagingRoot, rootStorageKey);

    await this.unitOfWork.ports.adapters.insertVersion({
      id: adapterVersionId,
      adapterId,
      versionNumber,
      trainingRunId: input.trainingRunId,
      baseModelId: input.baseModelId,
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
      await this.unitOfWork.ports.artifacts.insert({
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

  async updateAgentEvaluationRun(
    agent: ComputeTargetRecord,
    evaluationRunId: string,
    input: AgentEvaluationRunUpdate,
  ): Promise<void> {
    const run = await this.unitOfWork.ports.evaluations.findById(evaluationRunId);
    if (!run) throw new AgentValidationError(`Evaluation run not found: ${evaluationRunId}`);
    if (!run.jobId) throw new AgentValidationError('Evaluation run has no job');
    await requireAgentJob(this.unitOfWork.ports.jobs, agent, run.jobId);

    const now = this.clock.now();
    const summary =
      input.summary === undefined
        ? run.summaryJson
        : input.summary === null
          ? null
          : (input.summary as EvaluationSummary);
    await this.unitOfWork.ports.evaluations.update(evaluationRunId, {
      status: input.status,
      summaryJson: summary,
      failureCode: input.failureCode ?? run.failureCode,
      failureMessage: input.failureMessage ?? run.failureMessage,
      startedAt: input.started ? (run.startedAt ?? now) : run.startedAt,
      finishedAt: input.finished ? now : run.finishedAt,
      updatedAt: now,
    });
  }

  async registerEvaluationReportFromAgent(
    agent: ComputeTargetRecord,
    input: AgentRegisterEvaluationReportRequest,
  ): Promise<AgentRegisterEvaluationReportResponse> {
    const job = await requireAgentJob(this.unitOfWork.ports.jobs, agent, input.jobId);
    if (job.kind !== 'EVALUATION') {
      throw new AgentValidationError('Job is not an evaluation');
    }
    const run = await this.unitOfWork.ports.evaluations.findById(input.evaluationRunId);
    if (!run) throw new AgentValidationError('Evaluation run not found');
    if (run.jobId !== job.id) {
      throw new AgentValidationError('Evaluation run does not belong to this job');
    }
    if (run.reportArtifactId) {
      return {
        artifactId: run.reportArtifactId,
        evaluationRunId: run.id,
        reportKey: input.reportKey,
      };
    }

    assertStorageKeyBelongsToJobProject(job.projectId, input.reportKey);
    const hashed = await this.storage.checksumLocalFile(this.storage.absolutePathFor(input.reportKey));
    if (hashed.checksum !== input.checksumSha256 || hashed.sizeBytes !== input.sizeBytes) {
      throw new AgentValidationError('Evaluation report checksum/size mismatch');
    }
    if (!Value.Check(EvaluationSummarySchema, input.summary)) {
      throw new AgentValidationError('Evaluation summary is invalid');
    }

    const now = this.clock.now();
    const artifactId = randomUUID();
    await this.unitOfWork.transaction(async (ports) => {
      await ports.artifacts.insert({
        id: artifactId,
        projectId: job.projectId,
        ownerType: 'EVALUATION_RUN',
        ownerId: run.id,
        kind: 'EVALUATION_REPORT',
        storageKey: input.reportKey,
        filename: 'report.jsonl',
        contentType: 'application/x-ndjson',
        format: 'jsonl',
        checksumSha256: input.checksumSha256,
        sizeBytes: input.sizeBytes,
        createdAt: now,
      });
      await ports.evaluations.update(run.id, {
        summaryJson: input.summary as EvaluationSummary,
        reportArtifactId: artifactId,
        updatedAt: now,
      });
    });

    return {
      artifactId,
      evaluationRunId: run.id,
      reportKey: input.reportKey,
    };
  }
}

export {
  AgentAuthError,
  AgentValidationError,
  mapComputeTargetFull,
} from './agent-shared.js';
