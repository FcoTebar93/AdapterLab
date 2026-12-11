import { describe, expect, it } from 'vitest';
import { getApiBaseUrl } from './health';

describe('web health client', () => {
  it('defaults to the local API loopback URL', () => {
    expect(getApiBaseUrl()).toContain('127.0.0.1');
  });
});
