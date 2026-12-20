export type BaseModelRecord = {
  id: string;
  provider: string;
  modelId: string;
  revision: string;
  requestedRevision: string | null;
  architecture: string | null;
  taskType: string;
  parameterCount: number | null;
  license: string | null;
  gated: boolean;
  capabilitiesJson: Record<string, unknown> | null;
  modelCardJson: Record<string, unknown> | null;
  createdAt: Date;
  lastResolvedAt: Date;
};
