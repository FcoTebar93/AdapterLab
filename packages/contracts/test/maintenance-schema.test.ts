import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import {
  CleanupRequestSchema,
  CleanupResultSchema,
  DiskStatusSchema,
} from '../src/index.js';

describe('maintenance schemas', () => {
  it('accepts a disk status payload', () => {
    expect(
      Value.Check(DiskStatusSchema, {
        dataDir: '/tmp/adapterlab',
        totalBytes: 1000,
        freeBytes: 500,
        freeMb: 0.5,
        minFreeMb: 2048,
        warning: true,
        message: 'Low disk space',
      }),
    ).toBe(true);
  });

  it('accepts cleanup request defaults and result', () => {
    expect(Value.Check(CleanupRequestSchema, {})).toBe(true);
    expect(Value.Check(CleanupRequestSchema, { dryRun: true, purgeTerminalJobs: false })).toBe(
      true,
    );
    expect(
      Value.Check(CleanupResultSchema, {
        dryRun: true,
        stagingDirsRemoved: 0,
        stagingBytesFreed: 0,
        exportDirsRemoved: 0,
        jobsPurged: 0,
        jobEventsPurged: 0,
        notes: ['ok'],
      }),
    ).toBe(true);
  });
});
