import type { SystemCapabilitiesResponse } from '@adapterlab/contracts';
import { apiFetch } from './client';

export async function fetchSystemCapabilities(
  signal?: AbortSignal,
): Promise<SystemCapabilitiesResponse> {
  return apiFetch<SystemCapabilitiesResponse>('/api/v1/system/capabilities', { signal });
}
