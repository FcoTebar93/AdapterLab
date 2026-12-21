import type { PortAllocator } from '../../domain/ports/port-allocator.js';
import { allocatePort } from './allocate-port.js';

export class NodePortAllocator implements PortAllocator {
  allocate(host: string, start: number, end: number, reserved: Set<number> = new Set()): Promise<number> {
    return allocatePort(host, start, end, reserved);
  }
}
