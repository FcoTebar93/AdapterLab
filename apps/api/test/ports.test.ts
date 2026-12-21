import { describe, expect, it } from 'vitest';
import { allocatePort, isPortFree } from '../src/adapters/process/allocate-port.js';

describe('inference port allocation', () => {
  it('finds a free loopback port in range', async () => {
    const port = await allocatePort('127.0.0.1', 19000, 19050);
    expect(port).toBeGreaterThanOrEqual(19000);
    expect(port).toBeLessThanOrEqual(19050);
    expect(await isPortFree('127.0.0.1', port)).toBe(true);
  });
});
