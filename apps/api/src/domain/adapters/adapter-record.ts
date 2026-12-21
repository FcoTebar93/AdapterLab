import type { AdapterArtifactManifest, TrainingRunConfig } from '@adapterlab/contracts';
import type { TrainingEnvironmentRecord } from '../training/training-record.js';

export type AdapterTrainingManifestRecord = {
  trainingRunId: string | null;
  datasetVersionId: string | null;
  datasetFingerprint: string | null;
  baseModelId: string;
  baseModelRevision: string;
  seed: number | null;
  resolvedConfig: TrainingRunConfig | null;
  environment: TrainingEnvironmentRecord | null;
  softwareVersions: Record<string, string | null>;
  imported?: boolean;
  source?: string;
};

export type AdapterRecord = {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  baseModelId: string;
  createdAt: Date;
  updatedAt: Date;
};

export type AdapterVersionRecord = {
  id: string;
  adapterId: string;
  versionNumber: number;
  trainingRunId: string | null;
  baseModelId: string;
  peftType: string;
  adapterConfigJson: Record<string, unknown>;
  trainingManifestJson: AdapterTrainingManifestRecord;
  artifactManifestJson: AdapterArtifactManifest;
  status: string;
  totalBytes: number;
  createdAt: Date;
};
