import type { Sessao } from 'shared';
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

export type LocalSession = Sessao & { received: number; renewAt: number };
export function currentSession(): LocalSession | null {
  try { return JSON.parse(localStorage.getItem('sessao') ?? 'null'); }
  catch { return null; }
}

function renewAt(token: string, serverTime: number) {
  // A expiração lida no cliente serve apenas para agendar a renovação.
  let remaining = 86400000;
  try {
    const { exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (exp) remaining = exp * 1000 - serverTime;
  } catch { /* O servidor decide se o token é válido. */ }
  return Date.now() + Math.min(86400000, Math.max(0, remaining - Math.min(60000, remaining / 4)));
}

export function rememberSession(data: Sessao, token?: string) {
  const old = currentSession();
  if (!token && (old?.id !== data.id || old.servidor > data.servidor)) return;
  const received = Date.now();
  const next = token ? renewAt(token, data.servidor) : old!.renewAt;
  localStorage.setItem('sessao', JSON.stringify({ ...data, received, renewAt: next }));
  window.dispatchEvent(new Event('kaizen-sessao'));
}

// Uma aba deve parar de escrever assim que outra conta assumir o armazenamento.
let bound: string | null = null;
export function bindIdentity() { bound = currentSession()?.id ?? readToken(); }
export function sameIdentity() { return !bound || bound === (currentSession()?.id ?? readToken()); }

const refreshUrl = '/v1/auth/sessao/renovar';
const pending = new Map<string, Promise<string>>();
function refresh(sid: string) {
  const inFlight = pending.get(sid);
  if (inFlight) return inFlight;
  const run = async () => {
    const old = currentSession();
    const token = readToken();
    if (old?.id !== sid || !token) throw new Error('A sessão mudou.');
    if (old.renewAt > Date.now()) return token;
    const { data } = await api.post<{ accessToken: string; sessao: Sessao }>(refreshUrl, {}, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (currentSession()?.id !== sid || data.sessao.id !== sid || readToken() !== token) throw new Error('A sessão mudou.');
    localStorage.setItem('accessToken', data.accessToken);
    rememberSession(data.sessao, data.accessToken);
    return data.accessToken;
  };
  const work = Promise.resolve(navigator.locks ? navigator.locks.request(`kaizen-renovar-${sid}`, run) : run());
  pending.set(sid, work);
  return work.finally(() => pending.delete(sid));
}

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const login = config.url === '/v1/auth/login';
    if ((login || config.url === refreshUrl || config.url === '/v1/auth/logout') &&
        process.env.NEXT_PUBLIC_API_URL?.startsWith('http')) config.baseURL = '/api';
    if (login || config.url === refreshUrl || config.url === '/v1/auth/logout') config.withCredentials = true;
    if (!login && !sameIdentity()) throw new Error('A conta mudou em outra aba. Abra a página novamente.');
    const token = login ? null : readToken();
    if (token && config.url !== refreshUrl) config.headers.Authorization = `Bearer ${token}`;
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
    // Antes do envio, nunca repetir automaticamente uma mutação já despachada.
    const current = token && currentSession();
    if (current && config.url !== refreshUrl && current.renewAt <= Date.now()) {
      return refresh(current.id).then(fresh => {
        if (readToken() !== fresh) throw new Error('A sessão mudou.');
        config.headers.Authorization = `Bearer ${fresh}`;
        return config;
      });
    }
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
    // Só a primeira recusa da credencial atual pode iniciar a navegação.
    if ((!currentToken && rejectedAuthorization) || (currentToken && rejectedAuthorization !== `Bearer ${currentToken}`)) {
      return Promise.reject(error);
    }
    let actorId = 0;
    try { actorId = JSON.parse(localStorage.getItem('user') ?? sessionStorage.getItem('user') ?? 'null')?.id ?? 0; } catch { /* Unknown identity cannot own another tab's subscription. */ }
    if (currentSession()) {
      window.dispatchEvent(new Event('kaizen-guardar'));
      localStorage.removeItem('sessao');
    }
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
