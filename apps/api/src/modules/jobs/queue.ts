import type { Redis } from 'ioredis';
import type { JobStreamMessage } from '@adapterlab/contracts';

export const JOBS_STREAM = 'adapterlab:jobs';
export const JOBS_CONSUMER_GROUP = 'ml-workers';

export async function ensureJobsConsumerGroup(redis: Redis): Promise<void> {
  try {
    await redis.xgroup('CREATE', JOBS_STREAM, JOBS_CONSUMER_GROUP, '0', 'MKSTREAM');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes('BUSYGROUP')) {
      throw error;
    }
  }
}

export async function publishJobStreamMessage(
  redis: Redis,
  message: JobStreamMessage,
): Promise<string> {
  await ensureJobsConsumerGroup(redis);
  const id = await redis.xadd(
    JOBS_STREAM,
    '*',
    'job_id',
    message.jobId,
    'schema_version',
    String(message.schemaVersion),
    'created_at',
    message.createdAt,
    'event_type',
    message.eventType,
  );
  if (!id) {
    throw new Error('Redis XADD returned null');
  }
  return id;
}
