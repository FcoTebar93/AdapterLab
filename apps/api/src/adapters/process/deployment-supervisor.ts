import type { DeploymentHealth } from '@adapterlab/contracts';
import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, existsSync, type WriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../../db/client.js';
import { deployments, jobEvents, jobs } from '../../db/schema/index.js';
import { acquireGpuLease, releaseGpuLease } from '../../modules/deployments/gpu-lease.js';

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

export type RuntimeLaunchSpec = {
  deploymentId: string;
  jobId: string;
  host: string;
  port: number;
  dataDir: string;
  baseModelId: string;
  baseRevision: string;
  adapterRootKey: string;
  dtype: string;
  corsOrigin: string;
  leaseSeconds: number;
  healthPollMs: number;
  readyTimeoutMs: number;
};

type ManagedRuntime = {
  process: ChildProcess;
  logStream: WriteStream;
  logPath: string;
  stopRequested: boolean;
};

const managed = new Map<string, ManagedRuntime>();

async function appendJobEvent(
  db: AppDatabase,
  jobId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const events = await db
    .select({ sequence: jobEvents.sequence })
    .from(jobEvents)
    .where(eq(jobEvents.jobId, jobId));
  const next = events.reduce((max, item) => Math.max(max, item.sequence), 0) + 1;
  await db.insert(jobEvents).values({
    jobId,
    eventType,
    sequence: next,
    payloadJson: payload,
  });
}

async function updateJobTerminal(
  db: AppDatabase,
  jobId: string,
  status: 'SUCCEEDED' | 'FAILED' | 'CANCELLED',
  errorCode?: string,
  errorMessage?: string,
): Promise<void> {
  const now = new Date();
  await db
    .update(jobs)
    .set({
      status,
      errorCode: errorCode ?? null,
      errorMessage: errorMessage ?? null,
      finishedAt: now,
      updatedAt: now,
      leaseExpiresAt: null,
    })
    .where(eq(jobs.id, jobId));
  await appendJobEvent(db, jobId, 'STATE_CHANGED', {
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

export async function startRuntimeProcess(
  db: AppDatabase,
  log: SupervisorLogger,
  spec: RuntimeLaunchSpec,
): Promise<void> {
  const now = new Date();
  await db
    .update(deployments)
    .set({ status: 'STARTING', updatedAt: now, startedAt: now, failureCode: null, failureMessage: null })
    .where(eq(deployments.id, spec.deploymentId));
  await db
    .update(jobs)
    .set({ status: 'RUNNING', updatedAt: now, startedAt: now })
    .where(eq(jobs.id, spec.jobId));
  await appendJobEvent(db, spec.jobId, 'STATE_CHANGED', { status: 'RUNNING' });

  try {
    await acquireGpuLease(spec.dataDir, 'DEPLOYMENT', spec.deploymentId, spec.leaseSeconds);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await failDeployment(db, spec.deploymentId, spec.jobId, 'GPU_LEASE_HELD', message);
    return;
  }

  const logDir = join(spec.dataDir, 'projects', 'deployments', spec.deploymentId);
  await mkdir(logDir, { recursive: true });
  const logPath = join(logDir, 'runtime.log');
  const logStream = createWriteStream(logPath, { flags: 'a' });

  const args = buildRuntimeArgs(spec);
  log.info({ deploymentId: spec.deploymentId, args }, 'Spawning inference runtime');
  const child = spawn('uv', args, {
    cwd: findRepoRoot(),
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  child.stdout?.on('data', (chunk: Buffer) => logStream.write(chunk));
  child.stderr?.on('data', (chunk: Buffer) => logStream.write(chunk));

  managed.set(spec.deploymentId, { process: child, logStream, logPath, stopRequested: false });

  await db
    .update(deployments)
    .set({ processId: child.pid ?? null, updatedAt: new Date() })
    .where(eq(deployments.id, spec.deploymentId));
  await appendJobEvent(db, spec.jobId, 'LOG', {
    message: 'Inference runtime process started',
    pid: child.pid ?? null,
    port: spec.port,
    logPath,
  });

  child.on('exit', (code, signal) => {
    void onRuntimeExit(db, log, spec, code, signal);
  });

  const deadline = Date.now() + spec.readyTimeoutMs;
  while (Date.now() < deadline) {
    const current = managed.get(spec.deploymentId);
    if (!current || current.stopRequested) return;
    const health = await probeHealth(spec.host, spec.port);
    await db
      .update(deployments)
      .set({ healthJson: health, updatedAt: new Date() })
      .where(eq(deployments.id, spec.deploymentId));
    if (health.ok) {
      await db
        .update(deployments)
        .set({ status: 'RUNNING', updatedAt: new Date(), healthJson: health })
        .where(eq(deployments.id, spec.deploymentId));
      await updateJobTerminal(db, spec.jobId, 'SUCCEEDED');
      await appendJobEvent(db, spec.jobId, 'LOG', { message: 'Deployment healthy', health });
      return;
    }
    await sleep(spec.healthPollMs);
  }

  await stopRuntimeProcess(db, log, {
    deploymentId: spec.deploymentId,
    dataDir: spec.dataDir,
    reason: 'Ready timeout',
  });
  await failDeployment(
    db,
    spec.deploymentId,
    spec.jobId,
    'READY_TIMEOUT',
    `Runtime did not become healthy within ${spec.readyTimeoutMs}ms`,
  );
}

async function onRuntimeExit(
  db: AppDatabase,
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
    await releaseGpuLease(spec.dataDir, 'DEPLOYMENT', spec.deploymentId);
  } catch (error) {
    log.warn({ err: error }, 'GPU lease release after exit failed');
  }

  const [row] = await db
    .select({ status: deployments.status })
    .from(deployments)
    .where(eq(deployments.id, spec.deploymentId))
    .limit(1);
  if (!row) return;
  if (row.status === 'STOPPING' || row.status === 'STOPPED') {
    await db
      .update(deployments)
      .set({
        status: 'STOPPED',
        processId: null,
        stoppedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(deployments.id, spec.deploymentId));
    return;
  }
  if (row.status === 'FAILED') return;

  const message = `Runtime exited unexpectedly (code=${code}, signal=${signal})`;
  log.warn({ deploymentId: spec.deploymentId, code, signal }, message);
  await db
    .update(deployments)
    .set({
      status: 'FAILED',
      processId: null,
      failureCode: 'RUNTIME_EXIT',
      failureMessage: message,
      stoppedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(deployments.id, spec.deploymentId));
}

async function failDeployment(
  db: AppDatabase,
  deploymentId: string,
  jobId: string,
  code: string,
  message: string,
): Promise<void> {
  await db
    .update(deployments)
    .set({
      status: 'FAILED',
      failureCode: code,
      failureMessage: message,
      stoppedAt: new Date(),
      updatedAt: new Date(),
      processId: null,
    })
    .where(eq(deployments.id, deploymentId));
  await updateJobTerminal(db, jobId, 'FAILED', code, message);
}

export async function stopRuntimeProcess(
  db: AppDatabase,
  log: SupervisorLogger,
  input: { deploymentId: string; dataDir: string; reason?: string; stopJobId?: string },
): Promise<void> {
  const entry = managed.get(input.deploymentId);
  await db
    .update(deployments)
    .set({ status: 'STOPPING', updatedAt: new Date() })
    .where(eq(deployments.id, input.deploymentId));

  if (entry) {
    entry.stopRequested = true;
    log.info({ deploymentId: input.deploymentId, reason: input.reason }, 'Stopping runtime');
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
    await releaseGpuLease(input.dataDir, 'DEPLOYMENT', input.deploymentId);
  } catch (error) {
    log.warn({ err: error }, 'GPU lease release on stop failed');
  }

  await db
    .update(deployments)
    .set({
      status: 'STOPPED',
      processId: null,
      stoppedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(deployments.id, input.deploymentId));

  if (input.stopJobId) {
    await updateJobTerminal(db, input.stopJobId, 'SUCCEEDED');
  }
}

async function recoverUnhealthyDeployments(db: AppDatabase): Promise<void> {
  const unhealthy = await db
    .select()
    .from(deployments)
    .where(eq(deployments.status, 'UNHEALTHY'));
  for (const row of unhealthy) {
    if (!row.port) continue;
    const health = await probeHealth(row.host, row.port);
    if (health.ok) {
      await db
        .update(deployments)
        .set({ status: 'RUNNING', healthJson: health, updatedAt: new Date() })
        .where(eq(deployments.id, row.id));
    }
  }
}

export async function pollRunningDeployments(
  db: AppDatabase,
  log: SupervisorLogger,
  healthPollMs: number,
): Promise<() => void> {
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    try {
      const rows = await db
        .select()
        .from(deployments)
        .where(eq(deployments.status, 'RUNNING'));
      for (const row of rows) {
        if (!row.port) continue;
        const health = await probeHealth(row.host, row.port);
        if (!health.ok) {
          await db
            .update(deployments)
            .set({ status: 'UNHEALTHY', healthJson: health, updatedAt: new Date() })
            .where(eq(deployments.id, row.id));
          log.warn({ deploymentId: row.id, health }, 'Deployment became unhealthy');
        } else {
          await db
            .update(deployments)
            .set({ healthJson: health, updatedAt: new Date() })
            .where(eq(deployments.id, row.id));
        }
      }
      await recoverUnhealthyDeployments(db);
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
