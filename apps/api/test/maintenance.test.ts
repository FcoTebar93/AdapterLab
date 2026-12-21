import { access, mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/config.js';
import { getDiskStatus } from '../src/adapters/system/local-disk-probe.js';
import { LocalFilesystemArtifactStorage } from '../src/adapters/storage/local-filesystem-artifact-storage.js';
import { MaintenanceUseCases } from '../src/application/system/maintenance.js';
import { SystemClock } from '../src/domain/ports/clock.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function baseConfig(dataDir: string): AppConfig {
  return {
    host: '127.0.0.1',
    port: 8787,
    logLevel: 'info',
    corsOrigin: 'http://127.0.0.1:5173',
    corsOrigins: ['http://127.0.0.1:5173', 'http://localhost:5173'],
    dataDir,
    maxUploadBytes: 32_000_000,
    maxDatasetRows: 100_000,
    outboxPollIntervalMs: 1000,
    inferenceHost: '127.0.0.1',
    inferencePortStart: 9100,
    inferencePortEnd: 9199,
    deploymentHealthPollMs: 1000,
    deploymentReadyTimeoutMs: 30_000,
    gpuLeaseSeconds: 30,
    minFreeDiskMb: 1,
    stagingRetentionHours: 1,
    jobRetentionDays: 30,
    backupDir: join(dataDir, 'backups'),
    databaseUrl: 'postgresql://adapterlab:adapterlab@127.0.0.1:5432/adapterlab',
    redisUrl: 'redis://127.0.0.1:6379/0',
    hfToken: null,
  };
}

describe('getDiskStatus', () => {
  it('reports free space under dataDir without warning when threshold is low', async () => {
    const root = await mkdtemp(join(tmpdir(), 'adapterlab-disk-'));
    tempDirs.push(root);
    const status = await getDiskStatus(root, 1);
    expect(status.dataDir).toBe(root);
    expect(status.warning).toBe(false);
    expect(status.freeMb).toBeGreaterThan(0);
    expect(status.minFreeMb).toBe(1);
  });

  it('warns when minFreeMb exceeds available space', async () => {
    const root = await mkdtemp(join(tmpdir(), 'adapterlab-disk-warn-'));
    tempDirs.push(root);
    const status = await getDiskStatus(root, Number.MAX_SAFE_INTEGER);
    expect(status.warning).toBe(true);
    expect(status.message).toMatch(/Low disk space|Unable to probe/i);
  });
});

describe('runMaintenanceCleanup', () => {
  it('dry-run counts old staging dirs without deleting them', async () => {
    const root = await mkdtemp(join(tmpdir(), 'adapterlab-maint-'));
    tempDirs.push(root);
    const staging = join(root, 'staging', 'old-job');
    await mkdir(staging, { recursive: true });
    await writeFile(join(staging, 'blob.bin'), 'x');
    const old = new Date(Date.now() - 3 * 60 * 60 * 1000);
    await utimes(staging, old, old);

    const jobs = {
      listTerminalOlderThan: async () => {
        throw new Error('jobs should not be queried when purgeTerminalJobs is omitted');
      },
    };
    const storage = new LocalFilesystemArtifactStorage(root);

    const result = await new MaintenanceUseCases(
      jobs as never,
      storage,
      baseConfig(root),
      new SystemClock(),
    ).runMaintenanceCleanup({
      dryRun: true,
    });
    expect(result.dryRun).toBe(true);
    expect(result.stagingDirsRemoved).toBe(1);
    expect(result.stagingBytesFreed).toBeGreaterThan(0);
    await expect(access(staging)).resolves.toBeUndefined();
  });

  it('removes old staging dirs when dryRun is false', async () => {
    const root = await mkdtemp(join(tmpdir(), 'adapterlab-maint-rm-'));
    tempDirs.push(root);
    const staging = join(root, 'staging', 'old-job');
    await mkdir(staging, { recursive: true });
    await writeFile(join(staging, 'blob.bin'), 'delete-me');
    const old = new Date(Date.now() - 3 * 60 * 60 * 1000);
    await utimes(staging, old, old);
    const storage = new LocalFilesystemArtifactStorage(root);

    const result = await new MaintenanceUseCases(
      {} as never,
      storage,
      baseConfig(root),
      new SystemClock(),
    ).runMaintenanceCleanup({
      dryRun: false,
    });
    expect(result.dryRun).toBe(false);
    expect(result.stagingDirsRemoved).toBe(1);
    await expect(access(staging)).rejects.toThrow();
  });
});
