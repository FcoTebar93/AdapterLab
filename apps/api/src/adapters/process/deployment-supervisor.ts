import type { DeploymentHealth } from '@adapterlab/contracts';
import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, existsSync, type WriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { DeploymentRepository } from '../../domain/ports/deployment-repository.js';
import type { GpuLeasePort } from '../../domain/ports/gpu-lease.js';
import type { JobRepository } from '../../domain/ports/job-repository.js';
import type { RuntimeLaunchSpec, RuntimeProcessPort } from '../../domain/ports/runtime-process.js';

function findRepoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(join(dir, 'uv.lock')) || existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

export type SupervisorLogger = {
  info: (obj: object | string, msg?: string) => void;
  warn: (obj: object | string, msg?: string) => void;
  error: (obj: object | string, msg?: string) => void;
};

export type { RuntimeLaunchSpec };

type ManagedRuntime = {
  process: ChildProcess;
  logStream: WriteStream;
  logPath: string;
  stopRequested: boolean;
};

const managed = new Map<string, ManagedRuntime>();

async function appendJobEvent(
  jobs: JobRepository,
  jobId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await jobs.insertEvent({
    jobId,
    eventType,
    sequence: await jobs.nextEventSequence(jobId),
    payloadJson: payload,
  });
}

async function updateJobTerminal(
  jobs: JobRepository,
  jobId: string,
  status: 'SUCCEEDED' | 'FAILED' | 'CANCELLED',
  errorCode?: string,
  errorMessage?: string,
): Promise<void> {
  const now = new Date();
  await jobs.update(jobId, {
    status,
    errorCode: errorCode ?? null,
    errorMessage: errorMessage ?? null,
    finishedAt: now,
    updatedAt: now,
    leaseExpiresAt: null,
  });
  await appendJobEvent(jobs, jobId, 'STATE_CHANGED', {
    status,
    errorCode: errorCode ?? null,
    errorMessage: errorMessage ?? null,
  });
}

export async function probeHealth(host: string, port: number): Promise<DeploymentHealth> {
  const started = Date.now();
  const url = `http://${host}:${port}/health`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const latencyMs = Date.now() - started;
    let modelLoaded: boolean | null = null;
    let detail: string | null = null;
    try {
      const body = (await response.json()) as { status?: string; modelLoaded?: boolean; detail?: string };
      modelLoaded = typeof body.modelLoaded === 'boolean' ? body.modelLoaded : null;
      detail = body.detail ?? body.status ?? null;
    } catch {
      detail = 'Non-JSON health response';
    }
    return {
      ok: response.ok && modelLoaded !== false,
      checkedAt: new Date().toISOString(),
      statusCode: response.status,
      latencyMs,
      detail,
      modelLoaded,
    };
  } catch (error) {
    return {
      ok: false,
      checkedAt: new Date().toISOString(),
      statusCode: null,
      latencyMs: Date.now() - started,
      detail: error instanceof Error ? error.message : String(error),
      modelLoaded: null,
    };
  }
}

function buildRuntimeArgs(spec: RuntimeLaunchSpec): string[] {
  const adapterPath = join(spec.dataDir, spec.adapterRootKey);
  return [
    'run',
    '--package',
    'adapterlab-runtime',
    'python',
    '-m',
    'adapterlab_runtime',
    'serve',
    '--host',
    spec.host,
    '--port',
    String(spec.port),
    '--base-model',
    spec.baseModelId,
    '--revision',
    spec.baseRevision,
    '--adapter-path',
    adapterPath,
    '--dtype',
    spec.dtype,
    '--cors-origin',
    spec.corsOrigin,
  ];
}

export class NodeRuntimeProcess implements RuntimeProcessPort {
  constructor(
    private readonly deployments: DeploymentRepository,
    private readonly jobs: JobRepository,
    private readonly gpuLease: GpuLeasePort,
    private readonly log: SupervisorLogger,
  ) {}

  async start(spec: RuntimeLaunchSpec): Promise<void> {
    const now = new Date();
    await this.deployments.update(spec.deploymentId, {
      status: 'STARTING',
      updatedAt: now,
      startedAt: now,
      failureCode: null,
      failureMessage: null,
    });
    await this.jobs.update(spec.jobId, { status: 'RUNNING', updatedAt: now, startedAt: now });
    await appendJobEvent(this.jobs, spec.jobId, 'STATE_CHANGED', { status: 'RUNNING' });

    try {
      await this.gpuLease.acquire('DEPLOYMENT', spec.deploymentId, spec.leaseSeconds);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await failDeployment(this.deployments, this.jobs, spec.deploymentId, spec.jobId, 'GPU_LEASE_HELD', message);
      return;
    }

    const logDir = join(spec.dataDir, 'projects', 'deployments', spec.deploymentId);
    await mkdir(logDir, { recursive: true });
    const logPath = join(logDir, 'runtime.log');
    const logStream = createWriteStream(logPath, { flags: 'a' });

    const args = buildRuntimeArgs(spec);
    this.log.info({ deploymentId: spec.deploymentId, args }, 'Spawning inference runtime');
    const child = spawn('uv', args, {
      cwd: findRepoRoot(),
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    child.stdout?.on('data', (chunk: Buffer) => logStream.write(chunk));
    child.stderr?.on('data', (chunk: Buffer) => logStream.write(chunk));

    managed.set(spec.deploymentId, { process: child, logStream, logPath, stopRequested: false });

    await this.deployments.update(spec.deploymentId, {
      processId: child.pid ?? null,
      updatedAt: new Date(),
    });
    await appendJobEvent(this.jobs, spec.jobId, 'LOG', {
      message: 'Inference runtime process started',
      pid: child.pid ?? null,
      port: spec.port,
      logPath,
    });

    child.on('exit', (code, signal) => {
      void onRuntimeExit(this.deployments, this.jobs, this.gpuLease, this.log, spec, code, signal);
    });

    const deadline = Date.now() + spec.readyTimeoutMs;
    while (Date.now() < deadline) {
      const current = managed.get(spec.deploymentId);
      if (!current || current.stopRequested) return;
      const health = await probeHealth(spec.host, spec.port);
      await this.deployments.update(spec.deploymentId, { healthJson: health, updatedAt: new Date() });
      if (health.ok) {
        await this.deployments.update(spec.deploymentId, {
          status: 'RUNNING',
          updatedAt: new Date(),
          healthJson: health,
        });
        await updateJobTerminal(this.jobs, spec.jobId, 'SUCCEEDED');
        await appendJobEvent(this.jobs, spec.jobId, 'LOG', { message: 'Deployment healthy', health });
        return;
      }
      await sleep(spec.healthPollMs);
    }

    await this.stop({
      deploymentId: spec.deploymentId,
      dataDir: spec.dataDir,
      reason: 'Ready timeout',
    });
    await failDeployment(
      this.deployments,
      this.jobs,
      spec.deploymentId,
      spec.jobId,
      'READY_TIMEOUT',
      `Runtime did not become healthy within ${spec.readyTimeoutMs}ms`,
    );
  }

  async stop(input: {
    deploymentId: string;
    dataDir: string;
    reason?: string;
    stopJobId?: string;
  }): Promise<void> {
    const entry = managed.get(input.deploymentId);
    await this.deployments.update(input.deploymentId, { status: 'STOPPING', updatedAt: new Date() });

    if (entry) {
      entry.stopRequested = true;
      this.log.info({ deploymentId: input.deploymentId, reason: input.reason }, 'Stopping runtime');
      entry.process.kill('SIGTERM');
      const killed = await waitForExit(entry.process, 10_000);
      if (!killed) {
        entry.process.kill('SIGKILL');
        await waitForExit(entry.process, 5_000);
      }
      entry.logStream.end();
      managed.delete(input.deploymentId);
    }

    try {
      await this.gpuLease.release('DEPLOYMENT', input.deploymentId);
    } catch (error) {
      this.log.warn({ err: error }, 'GPU lease release on stop failed');
    }

    await this.deployments.update(input.deploymentId, {
      status: 'STOPPED',
      processId: null,
      stoppedAt: new Date(),
      updatedAt: new Date(),
    });

    if (input.stopJobId) {
      await updateJobTerminal(this.jobs, input.stopJobId, 'SUCCEEDED');
    }
  }
}

async function onRuntimeExit(
  deployments: DeploymentRepository,
  jobs: JobRepository,
  gpuLease: GpuLeasePort,
  log: SupervisorLogger,
  spec: RuntimeLaunchSpec,
  code: number | null,
  signal: NodeJS.Signals | null,
): Promise<void> {
  const entry = managed.get(spec.deploymentId);
  if (entry) {
    entry.logStream.end();
    managed.delete(spec.deploymentId);
  }
  try {
    await gpuLease.release('DEPLOYMENT', spec.deploymentId);
  } catch (error) {
    log.warn({ err: error }, 'GPU lease release after exit failed');
  }

  const row = await deployments.findById(spec.deploymentId);
  if (!row) return;
  if (row.status === 'STOPPING' || row.status === 'STOPPED') {
    await deployments.update(spec.deploymentId, {
      status: 'STOPPED',
      processId: null,
      stoppedAt: new Date(),
      updatedAt: new Date(),
    });
    return;
  }
  if (row.status === 'FAILED') return;

  const message = `Runtime exited unexpectedly (code=${code}, signal=${signal})`;
  log.warn({ deploymentId: spec.deploymentId, code, signal }, message);
  await deployments.update(spec.deploymentId, {
    status: 'FAILED',
    processId: null,
    failureCode: 'RUNTIME_EXIT',
    failureMessage: message,
    stoppedAt: new Date(),
    updatedAt: new Date(),
  });
}

async function failDeployment(
  deployments: DeploymentRepository,
  jobs: JobRepository,
  deploymentId: string,
  jobId: string,
  code: string,
  message: string,
): Promise<void> {
  await deployments.update(deploymentId, {
    status: 'FAILED',
    failureCode: code,
    failureMessage: message,
    stoppedAt: new Date(),
    updatedAt: new Date(),
    processId: null,
  });
  await updateJobTerminal(jobs, jobId, 'FAILED', code, message);
}

async function recoverUnhealthyDeployments(deployments: DeploymentRepository): Promise<void> {
  const unhealthy = await deployments.listByStatus('UNHEALTHY');
  for (const row of unhealthy) {
    if (!row.port) continue;
    const health = await probeHealth(row.host, row.port);
    if (health.ok) {
      await deployments.update(row.id, { status: 'RUNNING', healthJson: health, updatedAt: new Date() });
    }
  }
}

export async function pollRunningDeployments(
  deployments: DeploymentRepository,
  log: SupervisorLogger,
  healthPollMs: number,
): Promise<() => void> {
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    try {
      const rows = await deployments.listByStatus('RUNNING');
      for (const row of rows) {
        if (!row.port) continue;
        const health = await probeHealth(row.host, row.port);
        if (!health.ok) {
          await deployments.update(row.id, {
            status: 'UNHEALTHY',
            healthJson: health,
            updatedAt: new Date(),
          });
          log.warn({ deploymentId: row.id, health }, 'Deployment became unhealthy');
        } else {
          await deployments.update(row.id, { healthJson: health, updatedAt: new Date() });
        }
      }
      await recoverUnhealthyDeployments(deployments);
    } catch (error) {
      log.error({ err: error }, 'Deployment health poll failed');
    }
    if (!stopped) {
      setTimeout(() => void tick(), healthPollMs);
    }
  };
  setTimeout(() => void tick(), healthPollMs);
  return () => {
    stopped = true;
  };
}

export function getManagedDeploymentIds(): string[] {
  return [...managed.keys()];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}
