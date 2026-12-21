import type { JobStreamMessage } from '@adapterlab/contracts';

export interface JobQueue {
  publish(message: JobStreamMessage): Promise<void>;
}
