import type { BaseModelRecord } from '../models/base-model-record.js';

export type BaseModelWrite = {
  provider: string;
  modelId: string;
  revision: string;
  requestedRevision: string | null;
  architecture: string | null;
  taskType: string;
  parameterCount: number | null;
  license: string | null;
  gated: boolean;
  capabilitiesJson: Record<string, unknown>;
  modelCardJson: Record<string, unknown>;
  lastResolvedAt: Date;
  createdAt?: Date;
};

export interface BaseModelRepository {
  listResolved(): Promise<BaseModelRecord[]>;
  findById(id: string): Promise<BaseModelRecord | null>;
  findByProviderModelRevision(
    provider: string,
    modelId: string,
    revision: string,
  ): Promise<BaseModelRecord | null>;
  updateResolved(
    id: string,
    values: Omit<BaseModelWrite, 'provider' | 'modelId' | 'revision' | 'createdAt'>,
  ): Promise<BaseModelRecord>;
  insertResolved(values: BaseModelWrite & { createdAt: Date }): Promise<BaseModelRecord>;
}
