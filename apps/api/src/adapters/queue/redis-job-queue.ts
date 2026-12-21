import type { JobStreamMessage } from '@adapterlab/contracts';
import type { Redis } from 'ioredis';
import type { JobQueue } from '../../domain/ports/job-queue.js';
import { publishJobStreamMessage } from './redis-streams.js';

export class RedisJobQueue implements JobQueue {
  constructor(private readonly redis: Redis) {}

  async publish(message: JobStreamMessage): Promise<void> {
    if (this.redis.status !== 'ready') {
      await this.redis.connect();
    }
    await publishJobStreamMessage(this.redis, message);
  }
}
