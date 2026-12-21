import { and, asc, eq, isNull } from 'drizzle-orm';
import { outboxEvents, type OutboxEventRow } from '../../../db/schema/index.js';
import type {
  OutboxInsert,
  OutboxRecord,
  OutboxRepository,
} from '../../../domain/ports/outbox-repository.js';
import type { DrizzleExecutor } from './executor.js';

function mapRow(row: OutboxEventRow): OutboxRecord {
  return {
    id: row.id,
    aggregateType: row.aggregateType,
    aggregateId: row.aggregateId,
    eventType: row.eventType,
    payloadJson: row.payloadJson,
    publishedAt: row.publishedAt ?? null,
    attempts: row.attempts,
    lastError: row.lastError ?? null,
    createdAt: row.createdAt,
  };
}

export class DrizzleOutboxRepository implements OutboxRepository {
  constructor(private readonly db: DrizzleExecutor) {}

  async insert(values: OutboxInsert): Promise<void> {
    await this.db.insert(outboxEvents).values(values);
  }

  async listUnpublished(limit: number): Promise<OutboxRecord[]> {
    const rows = await this.db
      .select()
      .from(outboxEvents)
      .where(isNull(outboxEvents.publishedAt))
      .orderBy(asc(outboxEvents.createdAt))
      .limit(limit);
    return rows.map(mapRow);
  }

  async markPublished(id: string, publishedAt: Date, attempts: number): Promise<void> {
    await this.db
      .update(outboxEvents)
      .set({
        publishedAt,
        attempts,
        lastError: null,
      })
      .where(and(eq(outboxEvents.id, id), isNull(outboxEvents.publishedAt)));
  }

  async markFailed(id: string, attempts: number, lastError: string): Promise<void> {
    await this.db
      .update(outboxEvents)
      .set({
        attempts,
        lastError,
      })
      .where(eq(outboxEvents.id, id));
  }
}
