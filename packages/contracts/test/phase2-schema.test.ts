import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import {
  DatasetPreviewResponseSchema,
  DatasetSchema,
  DatasetVersionSchema,
} from '../src/index.js';

describe('Phase 2 contracts', () => {
  it('validates dataset and ready version payloads', () => {
    expect(
      Value.Check(DatasetSchema, {
        id: '11111111-1111-1111-1111-111111111111',
        projectId: '22222222-2222-2222-2222-222222222222',
        name: 'sft-demo',
        description: null,
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
        deletedAt: null,
      }),
    ).toBe(true);

    expect(
      Value.Check(DatasetVersionSchema, {
        id: '33333333-3333-3333-3333-333333333333',
        datasetId: '11111111-1111-1111-1111-111111111111',
        versionNumber: 1,
        format: 'JSONL',
        schemaType: 'CONVERSATIONAL',
        manifest: {
          schemaType: 'CONVERSATIONAL',
          format: 'JSONL',
          sourceFilename: 'train.jsonl',
          validationFilename: null,
          splitMode: 'DETERMINISTIC',
          validationRatio: 0.1,
          seed: 42,
          trainArtifactId: '44444444-4444-4444-4444-444444444444',
          validationArtifactId: '55555555-5555-5555-5555-555555555555',
          duplicateRowCount: 0,
          sourceChecksumSha256: 'a'.repeat(64),
        },
        rowCount: 10,
        trainRowCount: 9,
        validationRowCount: 1,
        contentFingerprint: 'b'.repeat(64),
        sourceChecksum: 'a'.repeat(64),
        status: 'READY',
        validationReport: {
          acceptedRows: 10,
          rejectedRows: 0,
          duplicateRows: 0,
          errors: [],
          warnings: [],
          truncated: false,
        },
        createdAt: '2026-12-11T00:00:00.000Z',
        createdBy: 'LOCAL_USER',
      }),
    ).toBe(true);
  });

  it('validates preview responses', () => {
    expect(
      Value.Check(DatasetPreviewResponseSchema, {
        versionId: '33333333-3333-3333-3333-333333333333',
        items: [
          {
            line: 1,
            split: 'train',
            record: {
              messages: [
                { role: 'user', content: 'hi' },
                { role: 'assistant', content: 'hello' },
              ],
            },
          },
        ],
        truncated: false,
      }),
    ).toBe(true);
  });
});
