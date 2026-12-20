import type { CleanupRequest, CleanupResult } from '@adapterlab/contracts';
import { and, inArray, lt } from 'drizzle-orm';
import type { Dirent } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppConfig } from '../../config.js';
import type { AppDatabase } from '../../db/client.js';
import { jobEvents, jobMetrics, jobs } from '../../db/schema/index.js';

async function dirSizeBytes(path: string): Promise<number> {
  try {
    const info = await stat(path);
    if (info.isFile()) return info.size;
    if (!info.isDirectory()) return 0;
    const entries = await readdir(path, { withFileTypes: true });
    let total = 0;
    for (const entry of entries) {
      total += await dirSizeBytes(join(path, entry.name));
    }
    return total;
  } catch {
    return 0;
  }
}

async function removeOldDirs(
  root: string,
  olderThanMs: number,
  dryRun: boolean,
): Promise<{ count: number; bytes: number }> {
  let count = 0;
  let bytes = 0;
  let entries: Dirent[] = [];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return { count, bytes };
  }
  const cutoff = Date.now() - olderThanMs;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = join(root, entry.name);
    try {
      const info = await stat(full);
      if (info.mtimeMs > cutoff) continue;
      const size = await dirSizeBytes(full);
      if (!dryRun) {
        await rm(full, { recursive: true, force: true });
      }
      count += 1;
      bytes += size;
    } catch {
      continue;
    }
  }
  return { count, bytes };
}

export async function runMaintenanceCleanup(
  db: AppDatabase,
  config: AppConfig,
  input: CleanupRequest,
): Promise<CleanupResult> {
  const dryRun = input.dryRun ?? false;
  const stagingMs = config.stagingRetentionHours * 60 * 60 * 1000;
  const stagingRoot = join(config.dataDir, 'staging');
  const exportsRoot = join(config.dataDir, 'exports');

  const staging = await removeOldDirs(stagingRoot, stagingMs, dryRun);
  const exports = await removeOldDirs(exportsRoot, stagingMs, dryRun);

  const jobsPurged = 0;
  let jobEventsPurged = 0;
  const notes: string[] = [
    `Staging retention: ${config.stagingRetentionHours}h`,
    `Job retention: ${config.jobRetentionDays}d`,
    'Job rows are retained for lineage; cleanup removes staging/exports and optional old events/metrics.',
  ];

  if (input.purgeTerminalJobs) {
    const cutoff = new Date(Date.now() - config.jobRetentionDays * 24 * 60 * 60 * 1000);
    const terminal = await db
      .select({ id: jobs.id })
      .from(jobs)
      .where(
        and(
          inArray(jobs.status, ['SUCCEEDED', 'FAILED', 'CANCELLED']),
          lt(jobs.finishedAt, cutoff),
        ),
      )
      .limit(500);

    const ids = terminal.map((row) => row.id);
    if (ids.length === 0) {
      notes.push('No terminal jobs older than retention window.');
    } else if (dryRun) {
      jobEventsPurged = ids.length;
      notes.push(`Dry-run: would purge events/metrics for ${ids.length} terminal jobs.`);
    } else {
      const deletedEvents = await db
        .delete(jobEvents)
        .where(inArray(jobEvents.jobId, ids))
        .returning({ id: jobEvents.id });
      jobEventsPurged = deletedEvents.length;
      await db.delete(jobMetrics).where(inArray(jobMetrics.jobId, ids));
      notes.push(`Purged events/metrics for ${ids.length} terminal jobs; job rows kept.`);
    }
  }

  return {
    dryRun,
    stagingDirsRemoved: staging.count,
    stagingBytesFreed: staging.bytes,
    exportDirsRemoved: exports.count,
    jobsPurged,
    jobEventsPurged,
    notes,
  };
}
