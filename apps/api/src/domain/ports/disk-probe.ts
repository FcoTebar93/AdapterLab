import type { DiskStatus } from '@adapterlab/contracts';

export interface DiskProbe {
  getStatus(): Promise<DiskStatus>;
}
