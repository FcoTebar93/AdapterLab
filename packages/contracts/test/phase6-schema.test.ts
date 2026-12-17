import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import {
  AdapterExportResultSchema,
  AdapterSchema,
  AdapterVersionSchema,
} from '../src/index.js';

describe('Phase 6 contracts', () => {
  it('validates adapter list item', () => {
    expect(
      Value.Check(AdapterSchema, {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        projectId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        name: 'my-adapter',
        description: null,
        baseModelId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        baseModelIdLabel: 'Qwen/Qwen2.5-0.5B-Instruct',
        baseModelRevision: 'abc123',
        versionCount: 1,
        latestVersionNumber: 1,
        createdAt: '2026-12-17T00:00:00.000Z',
        updatedAt: '2026-12-17T00:00:00.000Z',
      }),
    ).toBe(true);
  });

  it('validates adapter version with lineage', () => {
    expect(
      Value.Check(AdapterVersionSchema, {
        id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        adapterId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        adapterName: 'my-adapter',
        projectId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        versionNumber: 1,
        trainingRunId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        baseModelId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        peftType: 'LORA',
        status: 'READY',
        totalBytes: 128,
        adapterConfig: { r: 8 },
        trainingManifest: { seed: 42 },
        artifactManifest: {
          rootStorageKey: 'projects/x/adapters/y/versions/z/adapter',
          files: [
            {
              relativePath: 'adapter_config.json',
              checksumSha256: 'a'.repeat(64),
              sizeBytes: 12,
            },
          ],
        },
        lineage: {
          trainingRunId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          trainingRunName: 'run',
          datasetVersionId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          datasetFingerprint: 'sha256:abc',
          baseModelId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          baseModelProvider: 'HUGGING_FACE',
          baseModelIdLabel: 'Qwen/Qwen2.5-0.5B-Instruct',
          baseModelRevision: 'abc123',
          seed: 42,
          quantizationMode: 'NONE',
          preset: 'QUICK',
        },
        contentFingerprint: 'b'.repeat(64),
        createdAt: '2026-12-17T00:00:00.000Z',
      }),
    ).toBe(true);
  });

  it('validates export result', () => {
    expect(
      Value.Check(AdapterExportResultSchema, {
        adapterVersionId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        format: 'ZIP',
        filename: 'my-adapter-v1.zip',
        contentType: 'application/zip',
        sizeBytes: 100,
        checksumSha256: 'c'.repeat(64),
        localPath: null,
        fileCount: 3,
        contentFingerprint: 'd'.repeat(64),
      }),
    ).toBe(true);
  });
});
