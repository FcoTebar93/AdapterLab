import { Type, type Static } from '@sinclair/typebox';

export const DiskStatusSchema = Type.Object(
  {
    dataDir: Type.String({ minLength: 1 }),
    totalBytes: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
    freeBytes: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
    freeMb: Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
    minFreeMb: Type.Integer({ minimum: 0 }),
    warning: Type.Boolean(),
    message: Type.String(),
  },
  { additionalProperties: false },
);

export const CleanupRequestSchema = Type.Object(
  {
    dryRun: Type.Optional(Type.Boolean()),
    purgeTerminalJobs: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const CleanupResultSchema = Type.Object(
  {
    dryRun: Type.Boolean(),
    stagingDirsRemoved: Type.Integer({ minimum: 0 }),
    stagingBytesFreed: Type.Integer({ minimum: 0 }),
    exportDirsRemoved: Type.Integer({ minimum: 0 }),
    jobsPurged: Type.Integer({ minimum: 0 }),
    jobEventsPurged: Type.Integer({ minimum: 0 }),
    notes: Type.Array(Type.String()),
  },
  { additionalProperties: false },
);

export type DiskStatus = Static<typeof DiskStatusSchema>;
export type CleanupRequest = Static<typeof CleanupRequestSchema>;
export type CleanupResult = Static<typeof CleanupResultSchema>;
