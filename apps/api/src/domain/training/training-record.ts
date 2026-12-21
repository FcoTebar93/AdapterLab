import type { TrainingRunConfig } from '@adapterlab/contracts';

export type TrainingEnvironmentRecord = {
  pythonVersion: string | null;
  torchVersion: string | null;
  transformersVersion: string | null;
  peftVersion: string | null;
  trlVersion: string | null;
  bitsandbytesVersion: string | null;
  cudaAvailable: boolean;
  gpuName: string | null;
  workerVersion: string | null;
  os: string | null;
  quantization?: {
    mode: 'NONE' | '4BIT_NF4';
    computeDtype: string | null;
    doubleQuant: boolean | null;
  };
};

export type TrainingRunRecord = {
  id: string;
  projectId: string;
  name: string;
  status: string;
  baseModelId: string;
  datasetVersionId: string;
  trainingMethod: string;
  adapterMethod: string;
  quantizationMode: string;
  preset: string;
  configJson: TrainingRunConfig;
  environmentJson: TrainingEnvironmentRecord | null;
  seed: number;
  computeTargetId: string | null;
  jobId: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  failureCode: string | null;
  failureMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
};
