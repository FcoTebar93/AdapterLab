import type { EvaluationRunConfig, EvaluationSummary } from '@adapterlab/contracts';

export type EvaluationRunRecord = {
  id: string;
  projectId: string;
  name: string;
  adapterVersionId: string;
  datasetVersionId: string;
  baseModelId: string;
  status: string;
  configJson: EvaluationRunConfig;
  summaryJson: EvaluationSummary | null;
  reportArtifactId: string | null;
  jobId: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  failureCode: string | null;
  failureMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
};
