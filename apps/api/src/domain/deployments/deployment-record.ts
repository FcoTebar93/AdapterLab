import type { DeploymentConfig, DeploymentHealth } from '@adapterlab/contracts';

export type DeploymentRecord = {
  id: string;
  projectId: string;
  adapterVersionId: string;
  runtime: string;
  status: string;
  host: string;
  port: number | null;
  processId: number | null;
  configJson: DeploymentConfig;
  healthJson: DeploymentHealth | null;
  startJobId: string | null;
  stopJobId: string | null;
  startedAt: Date | null;
  stoppedAt: Date | null;
  failureCode: string | null;
  failureMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
};
