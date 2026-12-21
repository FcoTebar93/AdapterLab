import type { GpuLeasePort, GpuLeaseRecord } from '../../domain/ports/gpu-lease.js';
import { acquireGpuLease, getGpuLease, releaseGpuLease } from './gpu-lease-fs.js';

export class FilesystemGpuLease implements GpuLeasePort {
  constructor(private readonly dataDir: string) {}

  async get(): Promise<GpuLeaseRecord | null> {
    return getGpuLease(this.dataDir);
  }

  async acquire(
    ownerType: GpuLeaseRecord['ownerType'],
    ownerId: string,
    leaseSeconds: number,
  ): Promise<void> {
    await acquireGpuLease(this.dataDir, ownerType, ownerId, leaseSeconds);
  }

  async release(ownerType: GpuLeaseRecord['ownerType'], ownerId: string): Promise<void> {
    await releaseGpuLease(this.dataDir, ownerType, ownerId);
  }
}
