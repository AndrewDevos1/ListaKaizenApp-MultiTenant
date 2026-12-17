'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import api, { currentSession } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { usePonto } from '@/app/collaborator/ponto/usePonto';

type Lembrete = { id: string; pausaId: number; subscriptionId: number; dueAt: string; expiresAt: string; status: string; serverNow: string };
type Value = { identidadeLocal: string; push: ReturnType<typeof usePushNotifications>; lembrete: Lembrete | null; dueAt: string | null; agoraServidor: number | null; avisoLocal: string | null; registrarAvisoLocal: (dueAt: string | null) => void; dispensar: () => void; reconciliar: () => Promise<void>; ponto: ReturnType<typeof usePonto> };
const Context = createContext<Value | null>(null);

export function IntervaloLembreteProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const push = usePushNotifications();
  const { subscriptionId } = push;
  const pathname = usePathname();
  const [lembrete, setLembrete] = useState<Lembrete | null>(null);
  const [avisoLocal, setAvisoLocal] = useState<{ chave: string; dueAt: string } | null>(null);
  const [bannerVisivel, setBannerVisivel] = useState(true);
  const [agoraServidor, setAgoraServidor] = useState<number | null>(null);
  const generation = useRef(0);
  const invalidar = useCallback(() => { generation.current++; }, []);
  const identityRef = useRef('');
  const tenantId = (user as unknown as { restauranteId?: number })?.restauranteId ?? null;
  // O login direto omite impersonating e o perfil devolve false. Uma recarga deve
  // manter a pausa, mas um novo login na mesma conta deve começar sem avisos.
  const sessao = user?.impersonating ? `assistida-${user.impersonationSessionId}` : currentSession()?.id ?? 'direta';
  const identidadeLocal = `${user?.id ?? ''}:${tenantId ?? ''}:${sessao}`;
  const identidade = `${identidadeLocal}:${subscriptionId ?? ''}`;
  useEffect(() => { identityRef.current = identidade; generation.current++; }, [identidade]);
  const ponto = usePonto(identidadeLocal);

  const reconciliar = useCallback(async () => {
    const atual = ++generation.current;
    const chave = identityRef.current;
    if (!user?.id || !tenantId || !subscriptionId || user.impersonating) {
      if (atual === generation.current && chave === identityRef.current) setLembrete(null);
      return;
    }
    const requestStart = Date.now();
    try {
      const { data } = await api.get<Lembrete | null>('/v1/collaborator/ponto/intervalo/lembrete', { params: { subscriptionId } });
      const requestEnd = Date.now();
      if (atual !== generation.current || chave !== identityRef.current) return;
      const pausaCorrente = ponto.status?.ultimoRegistro?.tipo === 'PAUSA' ? ponto.status.ultimoRegistro.id : null;
      const elegivel = data && ['PENDENTE', 'PROCESSANDO', 'ACEITO_PROVEDOR'].includes(data.status) && data.pausaId === pausaCorrente && Date.parse(data.expiresAt) > Date.parse(data.serverNow);
      setLembrete(elegivel ? data : null);
      setAgoraServidor(data ? Date.parse(data.serverNow) - ((requestStart + requestEnd) / 2) : null);
    } catch { if (atual === generation.current && chave === identityRef.current) setLembrete(null); }
  }, [user?.id, user?.impersonating, tenantId, subscriptionId, ponto.status?.ultimoRegistro]);

  useEffect(() => { setLembrete(null); return invalidar; }, [identidade, invalidar]);
  useEffect(() => { void reconciliar(); return invalidar; }, [pathname, reconciliar, invalidar]);
  const registrarAvisoLocal = (dueAt: string | null) => {
    const pausaId = ponto.status?.ultimoRegistro?.tipo === 'PAUSA' ? ponto.status.ultimoRegistro.id : null;
    if (!pausaId || !dueAt || !Number.isFinite(Date.parse(dueAt))) return;
    const chave = `intervalo-local:${identidadeLocal}:${pausaId}:${ponto.status?.ultimoRegistro?.versao ?? ''}:${ponto.status?.ultimoRegistro?.registradoEm ?? ''}`;
    sessionStorage.setItem(chave, dueAt);
    setAvisoLocal({ chave, dueAt });
  };
  useEffect(() => {
    const visivel = () => { if (document.visibilityState === 'visible') void reconciliar(); };
    const atualizar = () => void reconciliar();
    window.addEventListener('focus', atualizar); window.addEventListener('online', atualizar);
    document.addEventListener('visibilitychange', visivel);
    const poll = window.setInterval(atualizar, 30000);
    return () => { window.clearInterval(poll); window.removeEventListener('focus', atualizar); window.removeEventListener('online', atualizar); document.removeEventListener('visibilitychange', visivel); };
  }, [reconciliar]);
  const pausaId = ponto.status?.ultimoRegistro?.tipo === 'PAUSA' ? ponto.status.ultimoRegistro.id : null;
  const chaveLocal = pausaId ? `intervalo-local:${identidadeLocal}:${pausaId}:${ponto.status?.ultimoRegistro?.versao ?? ''}:${ponto.status?.ultimoRegistro?.registradoEm ?? ''}` : null;
  useEffect(() => {
    const dueAt = chaveLocal ? sessionStorage.getItem(chaveLocal) : null;
    setAvisoLocal(chaveLocal && dueAt ? { chave: chaveLocal, dueAt } : null);
  }, [chaveLocal]);
  useEffect(() => { if (lembrete && ponto.status?.ultimoRegistro?.tipo !== 'PAUSA') setLembrete(null); }, [lembrete, ponto.status]);

  const dispensar = () => { if (lembrete) sessionStorage.setItem(`intervalo-lembrete:${identidade}:${lembrete.id}`, '1'); setBannerVisivel(false); };
  useEffect(() => {
    setBannerVisivel(!lembrete || sessionStorage.getItem(`intervalo-lembrete:${identidade}:${lembrete.id}`) !== '1');
  }, [identidade, lembrete]);
  const avisoAtual = chaveLocal && avisoLocal?.chave === chaveLocal ? avisoLocal.dueAt : null;
  return <Context.Provider value={{ identidadeLocal, push, lembrete: bannerVisivel ? lembrete : null, dueAt: lembrete?.dueAt ?? avisoAtual, agoraServidor: lembrete ? agoraServidor : null, avisoLocal: avisoAtual, registrarAvisoLocal, dispensar, reconciliar, ponto }}>{children}</Context.Provider>;
}

export function useIntervaloLembrete() {
  const value = useContext(Context);
  if (!value) throw new Error('useIntervaloLembrete requer IntervaloLembreteProvider');
  return value;
}
