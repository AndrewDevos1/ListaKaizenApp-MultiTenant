import axios from 'axios';
import { createOfflineStore, flushMutations, tenantScope } from './offline-pwa';

export function getApiErrorMessage(error: unknown, fallback: string): string {
  return axios.isAxiosError<{ message?: string }>(error) ? error.response?.data?.message ?? fallback : fallback;
}
export function getApiErrorStatus(error: unknown): number | undefined { return axios.isAxiosError(error) ? error.response?.status : undefined; }
let _cachedToken: string | null | undefined;
export function invalidateTokenCache() { _cachedToken = undefined; }
function readToken(): string | null { if (_cachedToken !== undefined) return _cachedToken; return _cachedToken = localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken') ?? null; }
function currentTenant() { try { return tenantScope(JSON.parse(localStorage.getItem('user') ?? sessionStorage.getItem('user') ?? 'null')); } catch { return null; } }
export function clearOfflineTenant() { const tenant = currentTenant(); if (tenant && typeof window !== 'undefined') window.__kaizenOfflineStore.clearTenant(tenant); }

const api = axios.create({ baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api', timeout: 15000, headers: { 'Content-Type': 'application/json' } });
const announce = (name: string) => window.dispatchEvent(new Event(name));

export async function retryOfflineMutations() {
  const tenant = currentTenant();
  if (!tenant || !navigator.onLine) return;
  const result = await flushMutations(window.__kaizenOfflineStore, tenant, async (operation) => {
    await api.request({ method: operation.method, url: operation.url, data: operation.data, params: operation.params, headers: { ...operation.headers, 'Idempotency-Key': operation.idempotencyKey, 'X-Kaizen-Replay': '1' } });
  });
  announce(result.status === 'conflict' ? 'kaizen-offline-conflict' : 'kaizen-offline-queue');
}

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = readToken(); if (token) config.headers.Authorization = `Bearer ${token}`;
    const q = new URLSearchParams(window.location.search).get('restauranteId');
    if (q && /^\d+$/.test(q)) sessionStorage.setItem('restauranteId', q);
    const rid = sessionStorage.getItem('restauranteId');
    if (rid && config.url?.startsWith('/v1/admin/') && !config.params?.restauranteId) config.params = { ...config.params, restauranteId: rid };
  }
  return config;
});

api.interceptors.response.use((response) => response, (error) => {
  if (error.response?.status === 401 && typeof window !== 'undefined') {
    clearOfflineTenant(); invalidateTokenCache(); localStorage.removeItem('accessToken'); localStorage.removeItem('user'); sessionStorage.removeItem('accessToken'); sessionStorage.removeItem('user'); window.location.href = '/login';
  }
  return Promise.reject(error);
});

if (typeof window !== 'undefined') {
  window.__kaizenOfflineStore ??= createOfflineStore(window.localStorage);
  void retryOfflineMutations();
  window.addEventListener('online', () => { void retryOfflineMutations(); });
}
export default api;
