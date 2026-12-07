'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import api, { getApiErrorStatus } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import {
  clearPushSubscription, getPushRegistration, pushSessionKey,
  rememberPushOwner, subscriptionBody, supportsPush, vapidApplicationServerKey, withPushDeviceLock,
} from '@/lib/push-subscription';

type PushState = 'idle' | 'loading' | 'subscribed' | 'denied' | 'unsupported';
type PushTestResult = { providerAccepted: boolean; delivered: false; sound: 'best-effort' };

export function usePushNotifications() {
  const { user } = useAuth();
  const [state, setState] = useState<PushState>('idle');
  const [subscriptionId, setSubscriptionId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const busyRevision = useRef(0);
  const revision = useRef(0);
  const currentUser = useRef(user);
  const usuarioId = user?.id;
  const impersonating = Boolean(user?.impersonating);

  useEffect(() => {
    currentUser.current = user;
    revision.current++;
    busy.current = false;
  }, [user]);

  useEffect(() => {
    let disposed = false;
    const reconcile = async () => {
      if (busy.current) return;
      const requestRevision = ++revision.current;
      if (!usuarioId || impersonating || !supportsPush()) {
        setState('unsupported');
        return;
      }
      const session = pushSessionKey(usuarioId);
      const isCurrent = () => !disposed && requestRevision === revision.current &&
        session !== null && session === pushSessionKey(usuarioId);
      if (!isCurrent()) { setState('unsupported'); return; }
      if (Notification.permission === 'denied') { setState('denied'); return; }
      setState('idle');
      setError(null);
      try {
        await withPushDeviceLock(async (deviceActive) => {
          const stillCurrent = () => isCurrent() && deviceActive();
          if (!stillCurrent()) return;
          const registration = await getPushRegistration();
          const subscription = await registration?.pushManager.getSubscription();
          if (!subscription || !stillCurrent()) return;
          const { data } = await api.post<{ subscribed: boolean; id?: number }>(
            '/v1/push/subscription-status', subscriptionBody(subscription),
          );
          if (data.subscribed === true && stillCurrent()) await rememberPushOwner(usuarioId, subscription, stillCurrent);
          if (stillCurrent()) { setSubscriptionId(data.subscribed === true ? data.id ?? null : null); setState(data.subscribed === true ? 'subscribed' : 'idle'); }
        });
      } catch {
        if (isCurrent()) setError('Não foi possível confirmar as notificações. Tente novamente.');
      }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void reconcile(); };
    void reconcile();
    window.addEventListener('focus', reconcile);
    window.addEventListener('online', reconcile);
    window.addEventListener('storage', reconcile);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      window.removeEventListener('focus', reconcile);
      window.removeEventListener('online', reconcile);
      window.removeEventListener('storage', reconcile);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [usuarioId, impersonating]);

  const subscribeWithId = useCallback(async (): Promise<number | false> => {
    if (!user || user.impersonating || !supportsPush() || busy.current) return false;
    if (Notification.permission === 'denied') { setState('denied'); return false; }
    const session = pushSessionKey(user.id);
    let deviceActive = () => true;
    const isCurrent = () => session !== null && session === pushSessionKey(user.id) &&
      currentUser.current?.id === user.id && !currentUser.current.impersonating && deviceActive();
    if (!isCurrent()) return false;
    revision.current++;
    const operationRevision = ++busyRevision.current;
    busy.current = true;
    setState('loading');
    setError(null);
    try {
      // The permission request stays in the click call stack, before awaiting the device lock.
      const permission = Notification.permission === 'granted'
        ? 'granted' : await Notification.requestPermission();
      if (!isCurrent()) return false;
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'idle');
        return false;
      }
      const { data } = await api.get<{ publicKey: string }>('/v1/push/vapid-public-key');
      const applicationServerKey = vapidApplicationServerKey(data.publicKey);
      return await withPushDeviceLock(async (lockActive) => {
        deviceActive = lockActive;
        let createdSubscription: PushSubscription | null = null;
        try {
          if (!isCurrent()) return false;
          const registration = await getPushRegistration();
          if (!registration?.active) throw new Error('Push registration unavailable');
          let subscription = await registration.pushManager.getSubscription();
          if (!isCurrent()) return false;
          if (!subscription) {
            subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
            createdSubscription = subscription;
          }
          if (!isCurrent()) return false;
          const register = async (candidate: PushSubscription): Promise<number> => {
            const response = await api.post<{ subscribed: boolean; id?: number }>('/v1/push/subscribe', subscriptionBody(candidate));
            const id = response.data.id;
            if (response.data.subscribed !== true || typeof id !== 'number' || !Number.isSafeInteger(id)) throw new Error('Push registration was not confirmed');
            return id;
          };
          let registeredId: number;
          try {
            registeredId = await register(subscription);
          } catch (failure) {
            if (getApiErrorStatus(failure) !== 409 || !isCurrent()) throw failure;
            // This explicit gesture replaces a browser-controlled endpoint. No server transfer.
            if (!await subscription.unsubscribe()) throw new Error('Push replacement unavailable');
            if (!isCurrent()) return false;
            subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
            createdSubscription = subscription;
            if (!isCurrent()) return false;
            registeredId = await register(subscription);
          }
          if (!isCurrent() || !await rememberPushOwner(user.id, subscription, isCurrent)) return false;
          setSubscriptionId(registeredId);
          setState('subscribed');
          createdSubscription = null;
          return registeredId;
        } finally {
          // Keep the lock until local cleanup settles, so a different tab cannot reuse this endpoint.
          if (createdSubscription) await createdSubscription.unsubscribe().catch(() => false);
        }
      });
    } catch {
      if (session === pushSessionKey(user.id) && currentUser.current?.id === user.id) {
        setState('idle');
        setError('Não foi possível ativar as notificações neste dispositivo. Tente novamente.');
      }
      return false;
    } finally {
      if (busyRevision.current === operationRevision) busy.current = false;
    }
  }, [user]);

  const sendTest = useCallback(async (): Promise<PushTestResult | false> => {
    if (!user || user.impersonating || !subscriptionId || state !== 'subscribed' || busy.current) return false;
    const session = pushSessionKey(user.id);
    if (!session) return false;
    const operationRevision = ++busyRevision.current;
    busy.current = true;
    setError(null);
    try {
      const { data } = await api.post<PushTestResult>('/v1/push/test', { subscriptionId });
      if (session !== pushSessionKey(user.id) || currentUser.current?.id !== user.id) return false;
      if (!data.providerAccepted) setError('O provedor não aceitou a notificação de teste. Tente novamente.');
      return data;
    } catch {
      if (session === pushSessionKey(user.id) && currentUser.current?.id === user.id) setError('Não foi possível enviar a notificação de teste. Tente novamente.');
      return false;
    } finally { if (busyRevision.current === operationRevision) busy.current = false; }
  }, [user, subscriptionId, state]);

  const unsubscribe = useCallback(async () => {
    if (!user || user.impersonating || !pushSessionKey(user.id) || busy.current) return false;
    revision.current++;
    const operationRevision = ++busyRevision.current;
    busy.current = true;
    setState('loading');
    setError(null);
    const removed = await clearPushSubscription(api, user.id);
    if (busyRevision.current === operationRevision) busy.current = false;
    if (busyRevision.current === operationRevision && currentUser.current?.id === user.id && !currentUser.current.impersonating) {
      if (removed) setSubscriptionId(null);
      setState(removed ? 'idle' : 'subscribed');
      if (!removed) setError('Não foi possível desativar as notificações. Tente novamente.');
    }
    return removed;
  }, [user]);

  const subscribe = useCallback(async () => Boolean(await subscribeWithId()), [subscribeWithId]);
  return { state, subscriptionId, error, subscribe, subscribeWithId, unsubscribe, sendTest };
}
