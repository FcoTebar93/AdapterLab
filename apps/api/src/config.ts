import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

function expandHome(pathValue: string): string {
  if (pathValue === '~') {
    return homedir();
  }
  if (pathValue.startsWith('~/') || pathValue.startsWith('~\\')) {
    return join(homedir(), pathValue.slice(2));
  }
  return pathValue;
}

const envSchema = z.object({
  ADAPTERLAB_HOST: z.string().default('127.0.0.1'),
  ADAPTERLAB_PORT: z.coerce.number().int().positive().default(8787),
  ADAPTERLAB_LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  // Primary UI origin; localhost ↔ 127.0.0.1 siblings are also allowed (see expandCorsOrigins).
  ADAPTERLAB_CORS_ORIGIN: z.string().url().default('http://127.0.0.1:5173'),
  ADAPTERLAB_DATA_DIR: z.string().default('~/.adapterlab/data'),
  ADAPTERLAB_MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(100 * 1024 * 1024),
  ADAPTERLAB_MAX_DATASET_ROWS: z.coerce.number().int().positive().default(500_000),
  ADAPTERLAB_OUTBOX_POLL_MS: z.coerce.number().int().positive().default(1000),
  ADAPTERLAB_INFERENCE_HOST: z.string().default('127.0.0.1'),
  ADAPTERLAB_INFERENCE_PORT_START: z.coerce.number().int().min(1024).max(65535).default(18080),
  ADAPTERLAB_INFERENCE_PORT_END: z.coerce.number().int().min(1024).max(65535).default(18100),
  ADAPTERLAB_DEPLOYMENT_HEALTH_POLL_MS: z.coerce.number().int().positive().default(2000),
  ADAPTERLAB_DEPLOYMENT_READY_TIMEOUT_MS: z.coerce.number().int().positive().default(300_000),
  ADAPTERLAB_GPU_LEASE_SECONDS: z.coerce.number().int().positive().default(86_400),
  ADAPTERLAB_MIN_FREE_DISK_MB: z.coerce.number().int().nonnegative().default(2048),
  ADAPTERLAB_STAGING_RETENTION_HOURS: z.coerce.number().int().positive().default(24),
  ADAPTERLAB_JOB_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
  ADAPTERLAB_BACKUP_DIR: z.string().default('~/.adapterlab/backups'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  HF_TOKEN: z.string().optional(),
  HUGGING_FACE_HUB_TOKEN: z.string().optional(),
});

/** Allow both localhost and 127.0.0.1 for the same UI port (browsers treat them as distinct origins). */
export function expandCorsOrigins(primary: string): string[] {
  const origins = new Set<string>([primary]);
  try {
    const url = new URL(primary);
    if (url.hostname === '127.0.0.1') {
      url.hostname = 'localhost';
      origins.add(url.origin);
    } else if (url.hostname === 'localhost') {
      url.hostname = '127.0.0.1';
      origins.add(url.origin);
    }
  } catch {
    // keep primary only
  }
  return [...origins];
}

export type AppConfig = {
  host: string;
  port: number;
  logLevel: z.infer<typeof envSchema>['ADAPTERLAB_LOG_LEVEL'];
  corsOrigin: string;
  corsOrigins: string[];
  dataDir: string;
  maxUploadBytes: number;
  maxDatasetRows: number;
  outboxPollIntervalMs: number;
  inferenceHost: string;
  inferencePortStart: number;
  inferencePortEnd: number;
  deploymentHealthPollMs: number;
  deploymentReadyTimeoutMs: number;
  gpuLeaseSeconds: number;
  minFreeDiskMb: number;
  stagingRetentionHours: number;
  jobRetentionDays: number;
  backupDir: string;
  databaseUrl: string;
  redisUrl: string;
  hfToken: string | null;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  const hfToken = data.HF_TOKEN?.trim() || data.HUGGING_FACE_HUB_TOKEN?.trim() || null;
  if (data.ADAPTERLAB_INFERENCE_PORT_END < data.ADAPTERLAB_INFERENCE_PORT_START) {
    throw new Error('ADAPTERLAB_INFERENCE_PORT_END must be >= ADAPTERLAB_INFERENCE_PORT_START');
  }
  if (data.ADAPTERLAB_INFERENCE_HOST !== '127.0.0.1') {
    throw new Error('ADAPTERLAB_INFERENCE_HOST must be 127.0.0.1 in v1 (loopback only)');
  }
  if (data.ADAPTERLAB_HOST !== '127.0.0.1') {
    // Soft preference for loopback; still allow override for tunnels but warn via doctor.
  }
  const corsOrigin = data.ADAPTERLAB_CORS_ORIGIN;
  return {
    host: data.ADAPTERLAB_HOST,
    port: data.ADAPTERLAB_PORT,
    logLevel: data.ADAPTERLAB_LOG_LEVEL,
    corsOrigin,
    corsOrigins: expandCorsOrigins(corsOrigin),
    dataDir: expandHome(data.ADAPTERLAB_DATA_DIR),
    maxUploadBytes: data.ADAPTERLAB_MAX_UPLOAD_BYTES,
    maxDatasetRows: data.ADAPTERLAB_MAX_DATASET_ROWS,
    outboxPollIntervalMs: data.ADAPTERLAB_OUTBOX_POLL_MS,
    inferenceHost: data.ADAPTERLAB_INFERENCE_HOST,
    inferencePortStart: data.ADAPTERLAB_INFERENCE_PORT_START,
    inferencePortEnd: data.ADAPTERLAB_INFERENCE_PORT_END,
    deploymentHealthPollMs: data.ADAPTERLAB_DEPLOYMENT_HEALTH_POLL_MS,
    deploymentReadyTimeoutMs: data.ADAPTERLAB_DEPLOYMENT_READY_TIMEOUT_MS,
    gpuLeaseSeconds: data.ADAPTERLAB_GPU_LEASE_SECONDS,
    minFreeDiskMb: data.ADAPTERLAB_MIN_FREE_DISK_MB,
    stagingRetentionHours: data.ADAPTERLAB_STAGING_RETENTION_HOURS,
    jobRetentionDays: data.ADAPTERLAB_JOB_RETENTION_DAYS,
    backupDir: expandHome(data.ADAPTERLAB_BACKUP_DIR),
    databaseUrl: data.DATABASE_URL,
    redisUrl: data.REDIS_URL,
    hfToken,
  };
}
