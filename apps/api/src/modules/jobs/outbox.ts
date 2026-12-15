import type { JobStreamMessage } from '@adapterlab/contracts';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { AppDatabase } from '../../db/client.js';
import { outboxEvents } from '../../db/schema/index.js';
import { publishJobStreamMessage } from './queue.js';

export type OutboxDispatcherOptions = {
  db: AppDatabase;
  redis: Redis;
  log?: {
    info: (obj: object, msg?: string) => void;
    warn: (obj: object, msg?: string) => void;
    error: (obj: object, msg?: string) => void;
  };
  pollIntervalMs?: number;
  batchSize?: number;
};

export function startOutboxDispatcher(options: OutboxDispatcherOptions): () => void {
  const pollIntervalMs = options.pollIntervalMs ?? 1000;
  const batchSize = options.batchSize ?? 25;
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  let running = false;

  const tick = async (): Promise<void> => {
    if (stopped || running) return;
    running = true;
    try {
      await dispatchOutboxBatch(options.db, options.redis, batchSize, options.log);
    } catch (error) {
      options.log?.warn({ err: error }, 'Outbox dispatcher tick failed');
    } finally {
      running = false;
    }
  };

  void tick();
  timer = setInterval(() => {
    void tick();
  }, pollIntervalMs);

  return () => {
    stopped = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export async function dispatchOutboxBatch(
  db: AppDatabase,
  redis: Redis,
  batchSize: number,
  log?: OutboxDispatcherOptions['log'],
): Promise<number> {
  const unpublished = await db
    .select()
    .from(outboxEvents)
    .where(isNull(outboxEvents.publishedAt))
    .orderBy(asc(outboxEvents.createdAt))
    .limit(batchSize);

  let published = 0;
  for (const row of unpublished) {
    const payload = row.payloadJson as JobStreamMessage;
    try {
      if (redis.status !== 'ready') {
        await redis.connect();
      }
      await publishJobStreamMessage(redis, {
        jobId: String(payload.jobId ?? row.aggregateId),
        schemaVersion: Number(payload.schemaVersion ?? 1),
        createdAt: String(payload.createdAt ?? row.createdAt.toISOString()),
        eventType: (payload.eventType ?? row.eventType) as JobStreamMessage['eventType'],
      });
      await db
        .update(outboxEvents)
        .set({
          publishedAt: new Date(),
          attempts: row.attempts + 1,
          lastError: null,
        })
        .where(and(eq(outboxEvents.id, row.id), isNull(outboxEvents.publishedAt)));
      published += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await db
        .update(outboxEvents)
        .set({
          attempts: row.attempts + 1,
          lastError: message.slice(0, 1000),
        })
        .where(eq(outboxEvents.id, row.id));
      log?.warn({ err: error, outboxId: row.id }, 'Failed to publish outbox event');
    }
  }
  return published;
}
