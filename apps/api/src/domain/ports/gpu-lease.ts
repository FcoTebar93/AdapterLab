export type GpuLeaseOwnerType = 'TRAINING' | 'DEPLOYMENT';

export type GpuLeaseRecord = {
  ownerType: GpuLeaseOwnerType;
  ownerId: string;
  acquiredAt: string;
  expiresAt: string;
};

export interface GpuLeasePort {
  get(): Promise<GpuLeaseRecord | null>;
  acquire(ownerType: GpuLeaseOwnerType, ownerId: string, leaseSeconds: number): Promise<void>;
  release(ownerType: GpuLeaseOwnerType, ownerId: string): Promise<void>;
}
