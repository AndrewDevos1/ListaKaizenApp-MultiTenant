import axios from 'axios';
import { resolveRestauranteId } from './impersonation-context';
import { clearPushSubscription, PushIdentityChangeError } from './push-subscription';

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PushIdentityChangeError) return error.message;
  return axios.isAxiosError<{ message?: string }>(error) ? error.response?.data?.message ?? fallback : fallback;
}
export function getApiErrorStatus(error: unknown): number | undefined { return axios.isAxiosError(error) ? error.response?.status : undefined; }
let _cachedToken: string | null | undefined;
export function invalidateTokenCache() { _cachedToken = undefined; }
function readToken(): string | null {
  const storedToken = localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken') ?? null;
  if (_cachedToken !== storedToken) _cachedToken = storedToken;
  return _cachedToken;
}
const api = axios.create({ baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api', timeout: 15000, headers: { 'Content-Type': 'application/json' } });

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = readToken(); if (token) config.headers.Authorization = `Bearer ${token}`;
    const q = new URLSearchParams(window.location.search).get('restauranteId');
    const rid = resolveRestauranteId(q, sessionStorage.getItem('restauranteId'));
    if (q !== null) {
      if (rid) sessionStorage.setItem('restauranteId', String(rid));
      else sessionStorage.removeItem('restauranteId');
    }
    // These tenant resources use only explicit URL context, never a stale session selection.
    if (q && /^[1-9]\d*$/.test(q) && /^\/v1\/(items|areas|listas|notificacoes)(\/|$)/.test(config.url ?? '') && config.params?.restauranteId === undefined) {
      config.params = { ...config.params, restauranteId: q };
    }
    if (rid && (config.url?.startsWith('/v1/admin/') || config.url?.startsWith('/v1/collaborator/') || config.url?.startsWith('/v1/contador/')) && !config.params?.restauranteId) config.params = { ...config.params, restauranteId: rid };
  }
  return config;
});

api.interceptors.response.use((response) => response, async (error) => {
  if (error.response?.status === 401 && typeof window !== 'undefined') {
    // A refused sign-in belongs to the form and says nothing about an existing session.
    if (error.config?.url === '/v1/auth/login') return Promise.reject(error);
    const rejectedAuthorization = error.config?.headers?.Authorization ?? error.config?.headers?.authorization;
    const currentToken = localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken');
    // A delayed rejection from account A must not clear account B's newer session.
    if (currentToken && rejectedAuthorization !== `Bearer ${currentToken}`) {
      return Promise.reject(error);
    }
    let actorId = 0;
    try { actorId = JSON.parse(localStorage.getItem('user') ?? sessionStorage.getItem('user') ?? 'null')?.id ?? 0; } catch { /* Unknown identity cannot own another tab's subscription. */ }
    invalidateTokenCache(); localStorage.removeItem('accessToken'); localStorage.removeItem('user'); sessionStorage.removeItem('accessToken'); sessionStorage.removeItem('user'); sessionStorage.removeItem('restauranteId'); localStorage.removeItem('restauranteId'); sessionStorage.removeItem('impersonationOriginalTenant'); localStorage.removeItem('impersonationOriginalTenant');
    // Browser-only cleanup: a rejected DELETE must not recursively call this interceptor.
    // Reject this request immediately so a caller holding the push device lock can release it.
    // Cleanup/redirect proceeds independently; it must not await the same lock inside Axios.
    void clearPushSubscription(undefined, actorId).then(() => {
      // A profile check can finish while the user is already typing on /login.
      if (window.location.pathname !== '/login' && !readToken()) window.location.href = '/login';
    });
  }
  return Promise.reject(error);
});

export default api;
