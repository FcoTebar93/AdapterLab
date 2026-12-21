import type { DependencyCheck } from '@adapterlab/contracts';

export interface DependencyProbe {
  check(): Promise<DependencyCheck>;
}
