import type { AdapterArtifactManifest } from '@adapterlab/contracts';
import type {
  AdapterRecord,
  AdapterTrainingManifestRecord,
  AdapterVersionRecord,
} from '../adapters/adapter-record.js';

export type AdapterListRow = {
  adapter: AdapterRecord;
  modelId: string | null;
  revision: string | null;
};

export type AdapterVersionView = {
  version: AdapterVersionRecord;
  adapter: AdapterRecord;
  model: { provider: string; modelId: string; revision: string; id: string } | null;
  run: { id: string; name: string } | null;
};

export type AdapterVersionInsert = {
  id: string;
  adapterId: string;
  versionNumber: number;
  trainingRunId: string | null;
  baseModelId: string;
  adapterConfigJson: Record<string, unknown>;
  trainingManifestJson: AdapterTrainingManifestRecord;
  artifactManifestJson: AdapterArtifactManifest;
  status: string;
  totalBytes: number;
  createdAt: Date;
};

export interface AdapterRepository {
  listByProject(projectId: string): Promise<AdapterListRow[]>;
  findById(id: string): Promise<AdapterListRow | null>;
  listByProjectRaw(projectId: string): Promise<AdapterRecord[]>;
  insert(values: {
    id: string;
    projectId: string;
    name: string;
    description: string | null;
    baseModelId: string;
    createdAt: Date;
    updatedAt: Date;
  }): Promise<void>;
  touch(id: string, updatedAt: Date, baseModelId: string): Promise<void>;
  lockById(id: string): Promise<void>;
  listVersionSummaries(adapterId: string): Promise<Array<{ versionNumber: number; status: string }>>;
  versionStats(adapterId: string): Promise<{ versionCount: number; latestVersion: number | null }>;
  listVersions(adapterId: string): Promise<AdapterVersionView[]>;
  findVersionById(id: string): Promise<AdapterVersionView | null>;
  findVersionByTrainingRunId(trainingRunId: string): Promise<AdapterVersionRecord | null>;
  findAdapterVersionIdByTrainingRun(trainingRunId: string): Promise<string | null>;
  nextVersionNumber(adapterId: string): Promise<number>;
  insertVersion(values: AdapterVersionInsert): Promise<void>;
  markDeleted(id: string): Promise<void>;
  findReadyVersionInProject(
    adapterVersionId: string,
    projectId: string,
  ): Promise<AdapterVersionView | null>;
}
