import type { DeploymentConfig } from '@adapterlab/contracts';
import type { DeploymentRecord } from '../deployments/deployment-record.js';

export type DeploymentInsert = {
  id: string;
  projectId: string;
  adapterVersionId: string;
  status: string;
  host: string;
  port: number;
  configJson: DeploymentConfig;
  startJobId: string;
  createdAt: Date;
  updatedAt: Date;
};

export interface DeploymentRepository {
  listByProject(projectId: string, limit?: number): Promise<DeploymentRecord[]>;
  findById(id: string): Promise<DeploymentRecord | null>;
  insert(values: DeploymentInsert): Promise<DeploymentRecord>;
  findActiveInProject(projectId: string): Promise<{ id: string; status: string } | null>;
  listReservedPorts(): Promise<number[]>;
  listByStatus(status: string): Promise<DeploymentRecord[]>;
  update(
    id: string,
    patch: Partial<
      Pick<
        DeploymentRecord,
        | 'status'
        | 'processId'
        | 'healthJson'
        | 'stopJobId'
        | 'startedAt'
        | 'stoppedAt'
        | 'failureCode'
        | 'failureMessage'
        | 'updatedAt'
      >
    >,
  ): Promise<void>;
}
