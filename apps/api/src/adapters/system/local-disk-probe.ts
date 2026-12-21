import type { DiskStatus } from '@adapterlab/contracts';
import { mkdir, statfs } from 'node:fs/promises';
import type { DiskProbe } from '../../domain/ports/disk-probe.js';

export async function getDiskStatus(dataDir: string, minFreeMb: number): Promise<DiskStatus> {
  await mkdir(dataDir, { recursive: true });
  try {
    const info = await statfs(dataDir);
    const freeBytes = Number(info.bavail) * Number(info.bsize);
    const totalBytes = Number(info.blocks) * Number(info.bsize);
    const freeMb = freeBytes / (1024 * 1024);
    const warning = freeMb < minFreeMb;
    return {
      dataDir,
      totalBytes,
      freeBytes,
      freeMb: Number(freeMb.toFixed(1)),
      minFreeMb,
      warning,
      message: warning
        ? `Low disk space under ${dataDir}: ${freeMb.toFixed(0)} MB free (minimum ${minFreeMb} MB).`
        : `Disk OK under ${dataDir}: ${freeMb.toFixed(0)} MB free.`,
    };
  } catch (error) {
    return {
      dataDir,
      totalBytes: null,
      freeBytes: null,
      freeMb: null,
      minFreeMb,
      warning: true,
      message: `Unable to probe disk for ${dataDir}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

export class LocalDiskProbe implements DiskProbe {
  constructor(
    private readonly dataDir: string,
    private readonly minFreeMb: number,
  ) {}

  getStatus(): Promise<DiskStatus> {
    return getDiskStatus(this.dataDir, this.minFreeMb);
  }
}
