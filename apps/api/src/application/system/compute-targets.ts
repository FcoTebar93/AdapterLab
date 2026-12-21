import type {
  ComputeTargetSummary,
  HardwareCapabilities,
  LocalHeartbeatRequest,
  LocalHeartbeatResponse,
} from '@adapterlab/contracts';
import type { ComputeTargetRecord } from '../../domain/compute/compute-target-record.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { ComputeTargetRepository } from '../../domain/ports/compute-target-repository.js';
import { toIso } from '../../domain/shared/time.js';

export const LOCAL_COMPUTE_TARGET_NAME = 'Local machine';

export function mapComputeTarget(row: ComputeTargetRecord): ComputeTargetSummary {
  return {
    id: row.id,
    name: row.name,
    providerType: (row.providerType === 'REMOTE_AGENT' ? 'REMOTE_AGENT' : 'LOCAL') as
      | 'LOCAL'
      | 'REMOTE_AGENT',
    status: row.status as ComputeTargetSummary['status'],
    lastHeartbeatAt: toIso(row.lastHeartbeatAt),
  };
}

export function parseStoredHardware(
  capabilitiesJson: Record<string, unknown>,
): HardwareCapabilities | null {
  if (!capabilitiesJson || typeof capabilitiesJson !== 'object') {
    return null;
  }
  if (!('probedAt' in capabilitiesJson) || !('cuda' in capabilitiesJson)) {
    return null;
  }
  return capabilitiesJson as HardwareCapabilities;
}

export class ComputeTargetUseCases {
  constructor(
    private readonly computeTargets: ComputeTargetRepository,
    private readonly clock: Clock,
  ) {}

  async ensureLocalComputeTarget(): Promise<ComputeTargetRecord> {
    return this.computeTargets.ensureLocal(LOCAL_COMPUTE_TARGET_NAME);
  }

  async getLocalComputeTarget(): Promise<ComputeTargetRecord | null> {
    return this.computeTargets.getLocal();
  }

  async applyLocalHeartbeat(input: LocalHeartbeatRequest): Promise<LocalHeartbeatResponse> {
    const now = this.clock.now();
    const status = input.status ?? 'AVAILABLE';
    const existing = await this.ensureLocalComputeTarget();

    const updated = await this.computeTargets.updateHeartbeat(existing.id, {
      status,
      capabilitiesJson: input.capabilities,
      lastHeartbeatAt: now,
      updatedAt: now,
      name: LOCAL_COMPUTE_TARGET_NAME,
    });

    if (!updated) {
      throw new Error('Failed to update local compute target heartbeat');
    }

    return { computeTarget: mapComputeTarget(updated) };
  }
}
