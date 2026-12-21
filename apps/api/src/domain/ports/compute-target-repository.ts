import type { ComputeTargetRecord } from '../compute/compute-target-record.js';

export interface ComputeTargetRepository {
  list(): Promise<ComputeTargetRecord[]>;
  findById(id: string): Promise<ComputeTargetRecord | null>;
  getLocal(): Promise<ComputeTargetRecord | null>;
  ensureLocal(name: string): Promise<ComputeTargetRecord>;
  insertRemote(values: {
    id: string;
    projectId: string | null;
    name: string;
    agentTokenHash: string;
    tokenPrefix: string;
    createdAt: Date;
    updatedAt: Date;
  }): Promise<ComputeTargetRecord>;
  revoke(id: string, now: Date): Promise<ComputeTargetRecord | null>;
  findByTokenHash(hash: string): Promise<ComputeTargetRecord | null>;
  markStale(cutoff: Date, now: Date): Promise<number>;
  updateHeartbeat(
    id: string,
    patch: {
      status: string;
      capabilitiesJson: Record<string, unknown>;
      lastHeartbeatAt: Date;
      updatedAt: Date;
      name?: string;
    },
  ): Promise<ComputeTargetRecord | null>;
  markBusy(id: string, now: Date): Promise<void>;
  markAvailable(id: string, now: Date): Promise<void>;
}
