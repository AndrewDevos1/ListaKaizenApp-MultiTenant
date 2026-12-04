/** Browser subscription operations shared by the push UI and authentication cleanup. */
export interface PushSubscriptionBody {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushCleanupApi {
  delete(url: string, config: { data: { endpoint: string }; timeout: number }): Promise<unknown>;
  post?<T>(url: string, body: PushSubscriptionBody): Promise<{ data: T }>;
}

export class PushIdentityChangeError extends Error {
  constructor() {
    super('Não foi possível desativar as notificações da conta anterior. Tente novamente ou desative as notificações deste site no navegador antes de trocar de conta.');
    this.name = 'PushIdentityChangeError';
  }
}

const OWNER_STORAGE_KEY = 'kaizenPushDeviceOwner';
let sessionGeneration = 0;

export function supportsPush(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext === true &&
    'Notification' in window && 'PushManager' in window &&
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator &&
    'locks' in navigator && Boolean(window.crypto?.subtle);
}

export function pushSessionKey(usuarioId: number): string | null {
  try {
    const token = localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken');
    const raw = localStorage.getItem('user') ?? sessionStorage.getItem('user');
    const user = raw ? JSON.parse(raw) : null;
    if (!token || user?.id !== usuarioId || user.impersonating) return null;
    // This value stays in memory and must never be logged or persisted.
    return `${sessionGeneration}:${usuarioId}:${token}`;
  } catch {
    return null;
  }
}

async function withTimeout<T>(operation: Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Push operation timed out')), milliseconds);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function withPushDeviceLock<T>(operation: (isActive: () => boolean) => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (typeof navigator === 'undefined' || !('locks' in navigator)) {
    throw new Error('Push device coordination unavailable');
  }
  const controller = new AbortController();
  let active = true;
  let cancel: () => void = () => {};
  const cancelled = new Promise<never>((_, reject) => { cancel = () => reject(new Error('Push operation cancelled')); });
  const onAbort = () => { active = false; controller.abort(); cancel(); };
  if (signal?.aborted) onAbort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  try {
    // The UI wait is finite. An already-running browser operation retains the native lock
    // until its callback settles; expiry only invalidates subsequent effects and queued work.
    const locked = navigator.locks.request('kaizen-push-subscription', { signal: controller.signal }, () => {
      if (!active) throw new Error('Push operation cancelled');
      return operation(() => active);
    });
    return await withTimeout(Promise.race([locked, cancelled]), 15000);
  } finally {
    onAbort();
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function getPushRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
  // `ready` never resolves in environments where SwRegister deliberately disables the SW.
  return withTimeout(navigator.serviceWorker.getRegistration('/'), 3000);
}

export function subscriptionBody(subscription: PushSubscription): PushSubscriptionBody {
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
    throw new Error('Invalid browser push subscription');
  }
  return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
}

export function vapidApplicationServerKey(publicKey: string): Uint8Array<ArrayBuffer> {
  if (typeof publicKey !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(publicKey)) throw new Error('Push is unavailable');
  const unpadded = publicKey.replace(/=+$/, '');
  const base64 = (unpadded + '='.repeat((4 - unpadded.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  if (raw.length !== 65 || raw.charCodeAt(0) !== 4) throw new Error('Invalid VAPID public key');
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function readOwner(): { usuarioId: number; fingerprint: string } | null {
  try {
    const owner = JSON.parse(localStorage.getItem(OWNER_STORAGE_KEY) ?? 'null');
    return Number.isSafeInteger(owner?.usuarioId) && owner.usuarioId > 0 && /^[a-f0-9]{64}$/.test(owner.fingerprint)
      ? owner : null;
  } catch { return null; }
}

async function fingerprint(subscription: PushSubscription): Promise<string> {
  const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(subscription.endpoint));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Call under withPushDeviceLock, only after the server confirms this account and keys. */
export async function rememberPushOwner(usuarioId: number, subscription: PushSubscription, isCurrent: () => boolean): Promise<boolean> {
  const endpointFingerprint = await fingerprint(subscription);
  if (!isCurrent()) return false;
  localStorage.setItem(OWNER_STORAGE_KEY, JSON.stringify({ usuarioId, fingerprint: endpointFingerprint }));
  return true;
}

/** Best effort and bounded. actorId limits logout/revocation to the actor's subscription.
 * Omitting actorId is reserved for an explicit login, before installing the new identity.
 */
export async function clearPushSubscription(api?: PushCleanupApi, actorId?: number): Promise<boolean> {
  const generation = ++sessionGeneration;
  const abort = new AbortController();
  let active = true;
  let deviceActive = () => true;
  const isCurrent = () => active && deviceActive() && generation === sessionGeneration;
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return true;
    // Old browsers without Web Locks can still log in when no browser subscription exists.
    if (!('locks' in navigator)) {
      const registration = await getPushRegistration();
      return !registration?.pushManager || !await withTimeout(registration.pushManager.getSubscription(), 1000);
    }
    return await withTimeout(withPushDeviceLock(async (lockActive) => {
      deviceActive = lockActive;
      if (!isCurrent()) return false;
      const registration = await getPushRegistration();
      if (!isCurrent()) return false;
      if (!registration?.pushManager) return true;
      const subscription = await registration.pushManager.getSubscription();
      if (!isCurrent()) return false;
      if (!subscription) return true;
      const endpointFingerprint = await fingerprint(subscription);
      if (!isCurrent()) return false;
      const owner = readOwner();
      if (actorId !== undefined) {
        if (owner?.fingerprint === endpointFingerprint) {
          if (owner.usuarioId !== actorId) return true; // Another tab owns this device subscription.
        } else {
          // Reconcile legacy registrations without local ownership metadata, when authenticated.
          if (!api?.post || !pushSessionKey(actorId)) return false;
          const { data } = await api.post<{ subscribed: boolean }>('/v1/push/subscription-status', subscriptionBody(subscription));
          if (!isCurrent()) return false;
          if (data.subscribed !== true) return true; // Never revoke another account silently.
        }
      }
      if (!isCurrent()) return false;
      const revokeBrowser = async () => {
        const removed = await subscription.unsubscribe();
        if (!isCurrent()) return false;
        if (!removed && await registration.pushManager.getSubscription()) return false;
        if (!isCurrent()) return false;
        if (readOwner()?.fingerprint === endpointFingerprint) localStorage.removeItem(OWNER_STORAGE_KEY);
        void registration.getNotifications?.()
          .then(notifications => { if (isCurrent()) notifications.forEach(notification => notification.close()); })
          .catch(() => undefined);
        return true;
      };
      // Server failure must never prevent local revocation; server success alone is insufficient.
      if (api) void api.delete('/v1/push/subscribe', { data: { endpoint: subscription.endpoint }, timeout: 2000 }).catch(() => undefined);
      return revokeBrowser();
    }, abort.signal), 2500);
  } catch {
    return false;
  } finally {
    active = false;
    abort.abort();
  }
}
