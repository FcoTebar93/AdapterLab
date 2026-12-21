export type OutboxInsert = {
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payloadJson: Record<string, unknown>;
};

export type OutboxRecord = {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payloadJson: Record<string, unknown>;
  publishedAt: Date | null;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
};

export interface OutboxRepository {
  insert(values: OutboxInsert): Promise<void>;
  listUnpublished(limit: number): Promise<OutboxRecord[]>;
  markPublished(id: string, publishedAt: Date, attempts: number): Promise<void>;
  markFailed(id: string, attempts: number, lastError: string): Promise<void>;
}
