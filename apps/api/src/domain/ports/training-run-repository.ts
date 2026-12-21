import type { TrainingRunConfig } from '@adapterlab/contracts';
import type { TrainingEnvironmentRecord, TrainingRunRecord } from '../training/training-record.js';

export type TrainingRunInsert = {
  id: string;
  projectId: string;
  name: string;
  status: string;
  baseModelId: string;
  datasetVersionId: string;
  quantizationMode: string;
  preset: string;
  configJson: TrainingRunConfig;
  seed: number;
  computeTargetId: string | null;
  jobId: string;
  createdAt: Date;
  updatedAt: Date;
};

export interface TrainingRunRepository {
  listByProject(projectId: string, limit?: number): Promise<TrainingRunRecord[]>;
  findById(id: string): Promise<TrainingRunRecord | null>;
  insert(values: TrainingRunInsert): Promise<TrainingRunRecord>;
  updateFromAgent(
    id: string,
    patch: {
      status: string;
      environmentJson: TrainingEnvironmentRecord | null;
      failureCode: string | null;
      failureMessage: string | null;
      startedAt: Date | null;
      finishedAt: Date | null;
      updatedAt: Date;
    },
  ): Promise<void>;
}
