import axios from 'axios';
import { resolveRestauranteId } from './impersonation-context';

export function getApiErrorMessage(error: unknown, fallback: string): string {
  return axios.isAxiosError<{ message?: string }>(error) ? error.response?.data?.message ?? fallback : fallback;
}
export function getApiErrorStatus(error: unknown): number | undefined { return axios.isAxiosError(error) ? error.response?.status : undefined; }
let _cachedToken: string | null | undefined;
export function invalidateTokenCache() { _cachedToken = undefined; }
function readToken(): string | null { if (_cachedToken !== undefined) return _cachedToken; return _cachedToken = localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken') ?? null; }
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

api.interceptors.response.use((response) => response, (error) => {
  if (error.response?.status === 401 && typeof window !== 'undefined') {
    invalidateTokenCache(); localStorage.removeItem('accessToken'); localStorage.removeItem('user'); sessionStorage.removeItem('accessToken'); sessionStorage.removeItem('user'); sessionStorage.removeItem('restauranteId'); localStorage.removeItem('restauranteId'); sessionStorage.removeItem('impersonationOriginalTenant'); localStorage.removeItem('impersonationOriginalTenant'); window.location.href = '/login';
  }
  return Promise.reject(error);
});

export default api;
