import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GpuLeaseError,
  acquireGpuLease,
  getGpuLease,
  releaseGpuLease,
} from '../src/modules/deployments/gpu-lease.js';

describe('GPU lease', () => {
  let dir: string;

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('acquires and releases for the same owner', async () => {
    dir = await mkdtemp(join(tmpdir(), 'adapterlab-lease-'));
    const lease = await acquireGpuLease(dir, 'DEPLOYMENT', 'dep-1', 60);
    expect(lease.ownerId).toBe('dep-1');
    expect((await getGpuLease(dir))?.ownerId).toBe('dep-1');
    await releaseGpuLease(dir, 'DEPLOYMENT', 'dep-1');
    expect(await getGpuLease(dir)).toBeNull();
  });

  it('blocks a second owner while held', async () => {
    dir = await mkdtemp(join(tmpdir(), 'adapterlab-lease-'));
    await acquireGpuLease(dir, 'TRAINING', 'train-1', 60);
    await expect(acquireGpuLease(dir, 'DEPLOYMENT', 'dep-1', 60)).rejects.toBeInstanceOf(
      GpuLeaseError,
    );
  });
});
