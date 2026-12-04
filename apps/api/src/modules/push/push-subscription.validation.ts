import { BadRequestException } from '@nestjs/common';
import { ECDH, timingSafeEqual } from 'node:crypto';

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

// Somente serviços de push conhecidos; nunca aceitar URLs arbitrárias ou IPs.
// web-push 3.6.7 não segue redirects. Manter essa propriedade ao atualizar a lib.
export function validatePushEndpoint(endpoint: string): string {
  if (typeof endpoint !== 'string' || endpoint.length > 4096 || /[\s\\\u0000-\u001f\u007f]/.test(endpoint)) {
    throw new BadRequestException('Endpoint de notificação inválido');
  }
  let url: URL;
  try { url = new URL(endpoint); } catch { throw new BadRequestException('Endpoint de notificação inválido'); }
  const host = url.hostname;
  const allowed = host === 'fcm.googleapis.com'
    || host === 'updates.push.services.mozilla.com'
    || host.endsWith('.push.apple.com')
    || host === 'notify.windows.com'
    || host.endsWith('.notify.windows.com');
  if (!allowed || url.protocol !== 'https:' || url.username || url.password || url.hash || (url.port && url.port !== '443')) {
    throw new BadRequestException('Endpoint de notificação não permitido');
  }
  return url.href;
}

function decodeKey(value: string, length: number): Buffer {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(value) || value.length > 88) {
    throw new BadRequestException('Chaves de notificação inválidas');
  }
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== length || bytes.toString('base64url') !== value.replace(/=+$/, '')) {
    throw new BadRequestException('Chaves de notificação inválidas');
  }
  return bytes;
}

export function validatePushSubscription(input: PushSubscriptionInput): PushSubscriptionInput {
  const endpoint = validatePushEndpoint(input?.endpoint);
  const publicKey = decodeKey(input?.keys?.p256dh, 65);
  const auth = decodeKey(input?.keys?.auth, 16);
  try {
    if (publicKey[0] !== 4) throw new Error();
    ECDH.convertKey(publicKey, 'prime256v1');
  } catch { throw new BadRequestException('Chaves de notificação inválidas'); }
  return { endpoint, keys: { p256dh: publicKey.toString('base64url'), auth: auth.toString('base64url') } };
}

export function samePushKeys(stored: { p256dh: string; auth: string }, keys: PushSubscriptionInput['keys']): boolean {
  try {
    return timingSafeEqual(decodeKey(stored.p256dh, 65), decodeKey(keys.p256dh, 65))
      && timingSafeEqual(decodeKey(stored.auth, 16), decodeKey(keys.auth, 16));
  } catch { return false; }
}
