import { describe, expect, it } from 'vitest';
import { generateAgentToken, generateTransferToken, hashToken } from '../src/modules/agents/tokens.js';

describe('agent tokens', () => {
  it('hashes deterministically and prefixes agent tokens', () => {
    const token = generateAgentToken();
    expect(token.raw.startsWith('alag_')).toBe(true);
    expect(token.prefix).toBe(token.raw.slice(0, 12));
    expect(hashToken(token.raw)).toBe(token.hash);
    expect(hashToken('other')).not.toBe(token.hash);
  });

  it('issues transfer tokens with altr_ prefix', () => {
    const token = generateTransferToken();
    expect(token.raw.startsWith('altr_')).toBe(true);
    expect(token.hash).toHaveLength(64);
  });
});
