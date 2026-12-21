import type { EvaluationRunConfig } from '@adapterlab/contracts';
import type { EvaluationRunRecord } from '../evaluations/evaluation-record.js';

export type EvaluationRunInsert = {
  id: string;
  projectId: string;
  name: string;
  adapterVersionId: string;
  datasetVersionId: string;
  baseModelId: string;
  status: string;
  configJson: EvaluationRunConfig;
  jobId: string;
  createdAt: Date;
  updatedAt: Date;
};

export interface EvaluationRepository {
  listByProject(
    projectId: string,
    adapterVersionId?: string,
    limit?: number,
  ): Promise<EvaluationRunRecord[]>;
  findById(id: string): Promise<EvaluationRunRecord | null>;
  insert(values: EvaluationRunInsert): Promise<EvaluationRunRecord>;
  update(
    id: string,
    patch: Partial<
      Pick<
        EvaluationRunRecord,
        | 'status'
        | 'summaryJson'
        | 'reportArtifactId'
        | 'startedAt'
        | 'finishedAt'
        | 'failureCode'
        | 'failureMessage'
        | 'updatedAt'
      >
    >,
  ): Promise<EvaluationRunRecord | null>;
}
