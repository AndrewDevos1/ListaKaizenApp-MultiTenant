'use client';

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
} from 'react';
import api, { bindIdentity, sameIdentity, currentSession, invalidateTokenCache, rememberSession } from '@/lib/api';
import { logoutWithLocalCleanup } from '@/lib/logout-local';
import { clearPushSubscription, PushIdentityChangeError } from '@/lib/push-subscription';
import { resolveRestauranteId, storeEffectiveTenant } from '@/lib/impersonation-context';
import { AuthUser, LoginResponse } from 'shared';

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  login: (identificador: string, senha: string, manterConectado?: boolean, inatividade?: number) => Promise<AuthUser>;
  logout: () => Promise<void>;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  updateAvatarUrl: (url: string | null) => void;
  refreshUser: () => Promise<void>;
  impersonate: (targetUserId: number, restauranteId: number) => Promise<void>;
  endImpersonation: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function readStoredUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  const raw =
    localStorage.getItem('user') ?? sessionStorage.getItem('user');
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function readStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return (
    localStorage.getItem('accessToken') ??
    sessionStorage.getItem('accessToken') ??
    null
  );
}

function storeLogin(data: LoginResponse, persistent = false) {
  const storage = !data.user.impersonating && (data.sessao || persistent) ? localStorage : sessionStorage;
  for (const store of [localStorage, sessionStorage]) {
    store.removeItem('accessToken');
    store.removeItem('user');
    store.removeItem('sessao');
  }
  storage.setItem('accessToken', data.accessToken);
  storage.setItem('user', JSON.stringify(data.user));
  if (!data.user.impersonating && data.sessao) rememberSession(data.sessao, data.accessToken);
  invalidateTokenCache();
  bindIdentity();
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Estado inicial estável entre server/client para evitar hydration mismatch.
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = readStoredToken();
    bindIdentity();
    const storedUser = readStoredUser();
    const sid = currentSession()?.id;
    if (!token || !storedUser) {
      setUser(null);
      setLoading(false);
      return;
    }

    // Exibir o nome do restaurante só após confirmar o perfil desta sessão.
    setUser({ ...storedUser, restaurante: null });
    void api.get<AuthUser>('/v1/auth/profile')
      .then(({ data }) => {
        if (readStoredToken() !== token && (!sid || sid !== currentSession()?.id)) return;
        const refreshed = { ...storedUser, ...data, restaurante: data.restaurante ?? null };
        const storage = localStorage.getItem('user') ? localStorage : sessionStorage;
        storage.setItem('user', JSON.stringify(refreshed));
        setUser(refreshed);
      })
      .catch(() => {
        // A 401 can expire the cached identity without navigating away from the login form.
        if (!readStoredToken()) setUser(null);
      })
      .finally(() => { setLoading(false); });
  }, []);

  useEffect(() => {
    if (!user?.impersonating) return;
    const check = () => {
      if (!sameIdentity()) {
        sessionStorage.removeItem('accessToken');
        sessionStorage.removeItem('user');
        sessionStorage.removeItem('restauranteId');
        sessionStorage.removeItem('impersonationOriginalTenant');
        window.location.replace('/');
      }
    };
    window.addEventListener('storage', check);
    return () => window.removeEventListener('storage', check);
  }, [user?.impersonating]);

  const login = useCallback(async (identificador: string, senha: string, manterConectado = false, inatividade?: number) => {
    // Não iniciar a contagem no outro aparelho se o preparo local falhar.
    if (!await clearPushSubscription(readStoredToken() ? api : undefined)) throw new PushIdentityChangeError();
    const { data } = await api.post<LoginResponse>('/v1/auth/login', { email: identificador, senha, ...(manterConectado ? { manterConectado } : inatividade ? { inatividade } : {}) });
    sessionStorage.removeItem('restauranteId');
    sessionStorage.removeItem('impersonationOriginalTenant');
    storeLogin(data, manterConectado);
    setUser(data.user);
    setLoading(false);
    return data.user;
  }, []);

  const replaceAuth = useCallback((data: LoginResponse) => {
    storeLogin(data);
    setUser(data.user);
  }, []);

  const impersonate = useCallback(async (targetUserId: number, restauranteId: number) => {
    const originalTenant = resolveRestauranteId(new URLSearchParams(window.location.search).get('restauranteId'), sessionStorage.getItem('restauranteId'));
    if (!await clearPushSubscription(api, readStoredUser()?.id ?? 0)) throw new PushIdentityChangeError();
    const { data } = await api.post<LoginResponse>('/v1/auth/impersonation/start', { targetUserId, restauranteId });
    sessionStorage.setItem('impersonationOriginalTenant', originalTenant === null ? '' : String(originalTenant));
    storeEffectiveTenant(sessionStorage, data.user.restauranteId);
    replaceAuth(data);
    window.location.href = '/';
  }, [replaceAuth]);

  const endImpersonation = useCallback(async () => {
    if (!await clearPushSubscription(undefined, readStoredUser()?.id ?? 0)) throw new PushIdentityChangeError();
    const { data } = await api.post<LoginResponse>('/v1/auth/impersonation/end');
    const originalTenant = resolveRestauranteId(null, sessionStorage.getItem('impersonationOriginalTenant'));
    storeEffectiveTenant(sessionStorage, data.user.role === 'SUPER_ADMIN' ? originalTenant : data.user.restauranteId);
    sessionStorage.removeItem('impersonationOriginalTenant');
    replaceAuth(data);
    window.location.href = '/admin/restaurantes';
  }, [replaceAuth]);

  const logout = useCallback(async () => {
    if (!sameIdentity()) { window.location.replace('/'); return; }
    const token = readStoredToken();
    const sid = currentSession()?.id;
    const changed = () => sid ? currentSession()?.id !== sid : readStoredToken() !== token;
    await clearPushSubscription(readStoredUser()?.impersonating ? undefined : api, readStoredUser()?.id ?? 0);
    if (changed()) return;
    try {
      await logoutWithLocalCleanup(
        () => api.post('/v1/auth/logout'),
        () => {
          if (changed()) return;
          invalidateTokenCache();
          localStorage.removeItem('sessao');
          localStorage.removeItem('accessToken');
          localStorage.removeItem('user');
          sessionStorage.removeItem('accessToken');
          sessionStorage.removeItem('user');
          for (const storage of [localStorage, sessionStorage]) {
            storage.removeItem('restauranteId');
            storage.removeItem('impersonationOriginalTenant');
          }
          bindIdentity();
          setUser(null);
          setLoading(false);
        },
      );
    } finally {
      if (!readStoredToken()) window.location.href = '/login';
    }
  }, []);

  const updateAvatarUrl = useCallback((url: string | null) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, avatarUrl: url };
      if (localStorage.getItem('user')) {
        localStorage.setItem('user', JSON.stringify(updated));
      } else if (sessionStorage.getItem('user')) {
        sessionStorage.setItem('user', JSON.stringify(updated));
      }
      return updated;
    });
  }, []);

  const refreshUser = useCallback(async () => {
    const token = readStoredToken();
    const usuarioId = readStoredUser()?.id;
    try {
      const { data } = await api.get<Partial<AuthUser>>('/v1/auth/profile');
      if (!data || readStoredToken() !== token || readStoredUser()?.id !== usuarioId) return;
      setUser((prev) => {
        if (!prev || prev.id !== usuarioId || readStoredToken() !== token) return prev;
        const updated = {
          ...prev,
          nome: data.nome ?? prev.nome,
          email: data.email ?? prev.email,
          role: data.role ?? prev.role,
          restauranteId: data.restauranteId === undefined ? prev.restauranteId : data.restauranteId,
          restaurante: data.restaurante ?? null,
          avatarUrl: data.avatarUrl ?? prev.avatarUrl,
          modulos: data.modulos ?? prev.modulos,
        };
        if (localStorage.getItem('user')) {
          localStorage.setItem('user', JSON.stringify(updated));
        } else if (sessionStorage.getItem('user')) {
          sessionStorage.setItem('user', JSON.stringify(updated));
        }
        return updated;
      });
    } catch {
      // silencioso se falhar
    }
  }, []);

  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, isAdmin, isSuperAdmin, updateAvatarUrl, refreshUser, impersonate, endImpersonation }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
