import type { JobStreamMessage } from '@adapterlab/contracts';
import type { JobQueue } from '../../domain/ports/job-queue.js';
import type { OutboxRepository } from '../../domain/ports/outbox-repository.js';

export type OutboxDispatcherOptions = {
  outbox: OutboxRepository;
  queue: JobQueue;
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
      await dispatchOutboxBatch(options.outbox, options.queue, batchSize, options.log);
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
  outbox: OutboxRepository,
  queue: JobQueue,
  batchSize: number,
  log?: OutboxDispatcherOptions['log'],
): Promise<number> {
  const unpublished = await outbox.listUnpublished(batchSize);

  let published = 0;
  for (const row of unpublished) {
    const payload = row.payloadJson as JobStreamMessage;
    try {
      await queue.publish({
        jobId: String(payload.jobId ?? row.aggregateId),
        schemaVersion: Number(payload.schemaVersion ?? 1),
        createdAt: String(payload.createdAt ?? row.createdAt.toISOString()),
        eventType: (payload.eventType ?? row.eventType) as JobStreamMessage['eventType'],
      });
      await outbox.markPublished(row.id, new Date(), row.attempts + 1);
      published += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await outbox.markFailed(row.id, row.attempts + 1, message.slice(0, 1000));
      log?.warn({ err: error, outboxId: row.id }, 'Failed to publish outbox event');
    }
  }
  return published;
}
