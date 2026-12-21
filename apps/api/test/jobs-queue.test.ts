import { describe, expect, it } from 'vitest';
import { JOBS_CONSUMER_GROUP, JOBS_STREAM } from '../src/adapters/queue/redis-streams.js';
import { loadConfig } from '../src/config.js';

describe('job queue constants', () => {
  it('uses the architecture stream and consumer group names', () => {
    expect(JOBS_STREAM).toBe('adapterlab:jobs');
    expect(JOBS_CONSUMER_GROUP).toBe('ml-workers');
  });
});

describe('outbox config', () => {
  it('loads outbox poll interval default', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://adapterlab:adapterlab@127.0.0.1:5432/adapterlab',
      REDIS_URL: 'redis://127.0.0.1:6379/0',
    });
    expect(config.outboxPollIntervalMs).toBe(1000);
  });
});
