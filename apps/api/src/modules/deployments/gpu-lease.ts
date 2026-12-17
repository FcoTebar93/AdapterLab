import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export type GpuLeaseOwnerType = 'TRAINING' | 'DEPLOYMENT';

export type GpuLease = {
  ownerType: GpuLeaseOwnerType;
  ownerId: string;
  acquiredAt: string;
  expiresAt: string;
};

export class GpuLeaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GpuLeaseError';
  }
}

function leasePath(dataDir: string): string {
  return join(dataDir, 'locks', 'gpu.lease');
}

async function readLease(dataDir: string): Promise<GpuLease | null> {
  try {
    const raw = await readFile(leasePath(dataDir), 'utf8');
    return JSON.parse(raw) as GpuLease;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return null;
    throw error;
  }
}

function isExpired(lease: GpuLease, now = Date.now()): boolean {
  return Date.parse(lease.expiresAt) <= now;
}

export async function acquireGpuLease(
  dataDir: string,
  ownerType: GpuLeaseOwnerType,
  ownerId: string,
  leaseSeconds: number,
): Promise<GpuLease> {
  const path = leasePath(dataDir);
  await mkdir(dirname(path), { recursive: true });
  const existing = await readLease(dataDir);
  const now = Date.now();
  if (existing && !isExpired(existing, now)) {
    if (existing.ownerType === ownerType && existing.ownerId === ownerId) {
      return existing;
    }
    throw new GpuLeaseError(
      `GPU lease held by ${existing.ownerType} ${existing.ownerId} until ${existing.expiresAt}`,
    );
  }

  const lease: GpuLease = {
    ownerType,
    ownerId,
    acquiredAt: new Date(now).toISOString(),
    expiresAt: new Date(now + leaseSeconds * 1000).toISOString(),
  };
  const tmp = `${path}.${process.pid}.${now}.tmp`;
  await writeFile(tmp, JSON.stringify(lease, null, 2), 'utf8');
  // Re-check after write to reduce race window.
  const raced = await readLease(dataDir);
  if (raced && !isExpired(raced, Date.now()) && !(raced.ownerType === ownerType && raced.ownerId === ownerId)) {
    await rm(tmp, { force: true });
    throw new GpuLeaseError(
      `GPU lease held by ${raced.ownerType} ${raced.ownerId} until ${raced.expiresAt}`,
    );
  }
  await rename(tmp, path);
  return lease;
}

export async function releaseGpuLease(
  dataDir: string,
  ownerType: GpuLeaseOwnerType,
  ownerId: string,
): Promise<void> {
  const existing = await readLease(dataDir);
  if (!existing) return;
  if (existing.ownerType !== ownerType || existing.ownerId !== ownerId) {
    throw new GpuLeaseError(
      `Cannot release GPU lease owned by ${existing.ownerType} ${existing.ownerId}`,
    );
  }
  await rm(leasePath(dataDir), { force: true });
}

export async function getGpuLease(dataDir: string): Promise<GpuLease | null> {
  const lease = await readLease(dataDir);
  if (!lease) return null;
  if (isExpired(lease)) {
    await rm(leasePath(dataDir), { force: true });
    return null;
  }
  return lease;
}
