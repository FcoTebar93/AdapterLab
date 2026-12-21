export type RuntimeLaunchSpec = {
  deploymentId: string;
  jobId: string;
  host: string;
  port: number;
  dataDir: string;
  baseModelId: string;
  baseRevision: string;
  adapterRootKey: string;
  dtype: string;
  corsOrigin: string;
  leaseSeconds: number;
  healthPollMs: number;
  readyTimeoutMs: number;
};

export interface RuntimeProcessPort {
  start(spec: RuntimeLaunchSpec): Promise<void>;
  stop(input: {
    deploymentId: string;
    dataDir: string;
    reason?: string;
    stopJobId?: string;
  }): Promise<void>;
}
