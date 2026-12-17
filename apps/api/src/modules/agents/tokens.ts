import { createHash, randomBytes } from 'node:crypto';

export function generateAgentToken(): { raw: string; hash: string; prefix: string } {
  const raw = `alag_${randomBytes(32).toString('base64url')}`;
  return { raw, hash: hashToken(raw), prefix: raw.slice(0, 12) };
}

export function generateTransferToken(): { raw: string; hash: string } {
  const raw = `altr_${randomBytes(24).toString('base64url')}`;
  return { raw, hash: hashToken(raw) };
}

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}
