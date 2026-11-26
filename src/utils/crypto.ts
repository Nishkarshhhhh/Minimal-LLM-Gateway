import { createHmac, randomBytes } from 'node:crypto';
import { env } from '../config/env';

export interface GeneratedVirtualApiKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}

export function hashApiKey(rawKey: string): string {
  return createHmac('sha256', env.API_KEY_PEPPER)
    .update(rawKey)
    .digest('hex');
}

export function generateVirtualApiKey(): GeneratedVirtualApiKey {
  const rawKey = `gw_live_${randomBytes(24).toString('hex')}`;
  const keyPrefix = rawKey.slice(0, 12);
  const keyHash = hashApiKey(rawKey);

  return {
    rawKey,
    keyPrefix,
    keyHash,
  };
}
