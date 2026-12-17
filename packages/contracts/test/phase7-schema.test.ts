import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import {
  CreateEvaluationRunRequestSchema,
  EvaluationJobSpecSchema,
  EvaluationReportResponseSchema,
  EvaluationSummarySchema,
} from '../src/index.js';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '../fixtures');

describe('Phase 7 contracts', () => {
  it('validates shared EvaluationJobSpec fixture', () => {
    const fixture = JSON.parse(
      readFileSync(join(fixturesDir, 'evaluation-job-spec.v1.json'), 'utf8'),
    ) as unknown;
    expect(Value.Check(EvaluationJobSpecSchema, fixture)).toBe(true);
  });

  it('rejects trustRemoteCode on evaluation base model', () => {
    const fixture = JSON.parse(
      readFileSync(join(fixturesDir, 'evaluation-job-spec.v1.json'), 'utf8'),
    ) as { baseModel: { trustRemoteCode: boolean } };
    fixture.baseModel.trustRemoteCode = true;
    expect(Value.Check(EvaluationJobSpecSchema, fixture)).toBe(false);
  });

  it('validates create request and summary shapes', () => {
    expect(
      Value.Check(CreateEvaluationRunRequestSchema, {
        name: 'smoke',
        adapterVersionId: '66666666-6666-4666-8666-666666666666',
        datasetVersionId: '88888888-8888-4888-8888-888888888888',
        compatibilityMode: false,
        computeLoss: false,
      }),
    ).toBe(true);

    expect(
      Value.Check(EvaluationSummarySchema, {
        sampleCount: 2,
        baseTokenCount: 10,
        adapterTokenCount: 12,
        baseLatencyMsTotal: 100,
        adapterLatencyMsTotal: 120,
        baseLatencyMsAvg: 50,
        adapterLatencyMsAvg: 60,
        baseLossAvg: null,
        adapterLossAvg: null,
        basePerplexityAvg: null,
        adapterPerplexityAvg: null,
        notes: ['no fabricated scores'],
      }),
    ).toBe(true);

    expect(
      Value.Check(EvaluationReportResponseSchema, {
        evaluationRunId: '33333333-3333-4333-8333-333333333333',
        summary: null,
        items: [],
        notes: ['Report not available until the evaluation succeeds.'],
      }),
    ).toBe(true);
  });
});
