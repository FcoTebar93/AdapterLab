export interface PortAllocator {
  allocate(host: string, start: number, end: number, reserved?: Set<number>): Promise<number>;
}
