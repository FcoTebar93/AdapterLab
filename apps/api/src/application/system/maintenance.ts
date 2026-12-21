import type { CleanupRequest, CleanupResult } from '@adapterlab/contracts';
import type { AppConfig } from '../../config.js';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { JobRepository } from '../../domain/ports/job-repository.js';

export class MaintenanceUseCases {
  constructor(
    private readonly jobs: JobRepository,
    private readonly storage: ArtifactStorage,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  async runMaintenanceCleanup(input: CleanupRequest): Promise<CleanupResult> {
    const dryRun = input.dryRun ?? false;
    const stagingMs = this.config.stagingRetentionHours * 60 * 60 * 1000;

    const staging = await this.storage.cleanupAgedChildDirs('staging', stagingMs, dryRun);
    const exports = await this.storage.cleanupAgedChildDirs('exports', stagingMs, dryRun);

    const jobsPurged = 0;
    let jobEventsPurged = 0;
    const notes: string[] = [
      `Staging retention: ${this.config.stagingRetentionHours}h`,
      `Job retention: ${this.config.jobRetentionDays}d`,
      'Job rows are retained for lineage; cleanup removes staging/exports and optional old events/metrics.',
    ];

    if (input.purgeTerminalJobs) {
      const cutoff = new Date(
        this.clock.now().getTime() - this.config.jobRetentionDays * 24 * 60 * 60 * 1000,
      );
      const ids = await this.jobs.listTerminalOlderThan(cutoff, 500);

      if (ids.length === 0) {
        notes.push('No terminal jobs older than retention window.');
      } else if (dryRun) {
        jobEventsPurged = ids.length;
        notes.push(`Dry-run: would purge events/metrics for ${ids.length} terminal jobs.`);
      } else {
        jobEventsPurged = await this.jobs.deleteEventsForJobs(ids);
        await this.jobs.deleteMetricsForJobs(ids);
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
}
