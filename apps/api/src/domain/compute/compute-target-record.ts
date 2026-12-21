export type ComputeTargetRecord = {
  id: string;
  projectId: string | null;
  name: string;
  providerType: string;
  status: string;
  capabilitiesJson: Record<string, unknown>;
  lastHeartbeatAt: Date | null;
  agentTokenHash: string | null;
  tokenPrefix: string | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ArtifactGrantRecord = {
  id: string;
  computeTargetId: string;
  jobId: string;
  storageKey: string;
  direction: string;
  tokenHash: string;
  expectedChecksumSha256: string | null;
  maxBytes: number | null;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
};
