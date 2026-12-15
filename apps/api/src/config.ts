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
  ADAPTERLAB_CORS_ORIGIN: z.string().url().default('http://127.0.0.1:5173'),
  ADAPTERLAB_DATA_DIR: z.string().default('~/.adapterlab/data'),
  ADAPTERLAB_MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(100 * 1024 * 1024),
  ADAPTERLAB_MAX_DATASET_ROWS: z.coerce.number().int().positive().default(500_000),
  ADAPTERLAB_OUTBOX_POLL_MS: z.coerce.number().int().positive().default(1000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  HF_TOKEN: z.string().optional(),
  HUGGING_FACE_HUB_TOKEN: z.string().optional(),
});

export type AppConfig = {
  host: string;
  port: number;
  logLevel: z.infer<typeof envSchema>['ADAPTERLAB_LOG_LEVEL'];
  corsOrigin: string;
  dataDir: string;
  maxUploadBytes: number;
  maxDatasetRows: number;
  outboxPollIntervalMs: number;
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
  return {
    host: data.ADAPTERLAB_HOST,
    port: data.ADAPTERLAB_PORT,
    logLevel: data.ADAPTERLAB_LOG_LEVEL,
    corsOrigin: data.ADAPTERLAB_CORS_ORIGIN,
    dataDir: expandHome(data.ADAPTERLAB_DATA_DIR),
    maxUploadBytes: data.ADAPTERLAB_MAX_UPLOAD_BYTES,
    maxDatasetRows: data.ADAPTERLAB_MAX_DATASET_ROWS,
    outboxPollIntervalMs: data.ADAPTERLAB_OUTBOX_POLL_MS,
    databaseUrl: data.DATABASE_URL,
    redisUrl: data.REDIS_URL,
    hfToken,
  };
}
