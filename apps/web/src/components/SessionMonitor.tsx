'use client';

import { useEffect, useState } from 'react';
import type { Sessao } from 'shared';
import { useAuth } from '@/contexts/AuthContext';
import api, { currentSession, rememberSession, type LocalSession } from '@/lib/api';

function seconds(deadline: number, session: LocalSession) {
  const now = session.servidor + Date.now() - session.received;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export default function SessionMonitor() {
  const { user, logout } = useAuth();
  const [state, setState] = useState<{ aviso: Sessao['aviso']; troca: number; inativo: number; offline: boolean }>();
  const [continueSession, setContinue] = useState<() => void>();

  const id = user && !user.impersonating && typeof window !== 'undefined' ? currentSession()?.id : null;
  useEffect(() => {
    if (!id) { setState(undefined); return; }
    let busy = false, stopped = false, offline = false, dirty = false;
    let checkAt = 0, sendAt = 0;

    async function sync(active: boolean) {
      if (stopped || busy || currentSession()?.id !== id) return;
      busy = true;
      if (active) dirty = false;
      try {
        const { data } = active
          ? await api.post<Sessao>('/v1/auth/sessao/atividade')
          : await api.get<Sessao>('/v1/auth/sessao');
        if (stopped || data.id !== id) return;
        rememberSession(data);
        offline = false;
      } catch {
        offline = true;
        if (active) dirty = true;
      } finally {
        busy = false;
        checkAt = Date.now() + (offline ? 5000 : 10000);
        if (active) sendAt = Date.now() + (offline ? 5000 : 15000);
      }
    }

    function tick() {
      const info = currentSession();
      if (!info || info.id !== id || stopped) return;
      const troca = info.aviso ? seconds(info.aviso.ate, info) : Infinity;
      const inativo = info.minutos ? seconds(info.ultimaAtividade + info.minutos * 60000, info) : Infinity;
      const expired = !inativo || !troca;
      if (dirty && Date.now() >= sendAt && !expired) void sync(true);
      else if (Date.now() >= checkAt || (expired && !offline)) void sync(false);
      if (info.aviso || inativo <= 60) setState({ aviso: info.aviso, troca, inativo, offline });
      else setState(undefined);
    }

    function activity(event: Event) {
      if (!event.isTrusted || document.hidden) return;
      dirty = true;
      if (Date.now() >= sendAt) tick();
    }
    function check() {
      // Ocultar a página também ocorre ao navegar para o login após um 401.
      if (document.hidden) return;
      checkAt = 0;
      tick();
    }
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      if (currentSession()?.id !== id) {
        window.dispatchEvent(new Event('kaizen-guardar'));
        window.location.replace('/');
      } else check();
    }
    function storage(event: StorageEvent) {
      if (event.key !== 'sessao' && event.key !== 'accessToken' && event.key !== null) return;
      if (currentSession()?.id !== id) {
        window.dispatchEvent(new Event('kaizen-guardar'));
        window.location.replace('/');
      } else tick();
    }
    const events = ['keydown', 'input', 'pointerdown', 'touchstart', 'wheel'];
    events.forEach(name => document.addEventListener(name, activity, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    window.addEventListener('pageshow', restore);
    window.addEventListener('storage', storage);
    window.addEventListener('kaizen-sessao', tick);
    const timer = window.setInterval(tick, 1000);
    setContinue(() => () => { sendAt = 0; dirty = true; tick(); });
    tick();
    return () => {
      stopped = true;
      clearInterval(timer);
      events.forEach(name => document.removeEventListener(name, activity, true));
      window.removeEventListener('storage', storage);
      window.removeEventListener('online', check);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('kaizen-sessao', tick);
      document.removeEventListener('visibilitychange', check);
    };
  }, [id]);

  if (!state || !user) return null;
  const { aviso, troca, inativo, offline } = state;
  const locked = !inativo || (!troca && aviso?.tipo === 'anterior');
  return <div role="alert" className={locked ? 'position-fixed top-0 bottom-0 start-0 end-0 bg-body d-grid align-items-center' : 'position-fixed bottom-0 start-0 end-0'}
    style={{ zIndex: 1090 }} onKeyDown={e => { if (locked) e.stopPropagation(); }}>
    <div className="alert alert-warning mx-auto shadow mb-2 px-3" style={{ maxWidth: 620 }}>
      {locked ? <strong>{offline ? 'Sem conexão. Reconecte para confirmar sua sessão.' : 'Confirmando a sessão…'}</strong>
        : aviso && troca > 0 ? <strong>{aviso.tipo === 'anterior'
          ? `Novo acesso em outro aparelho. Esta sessão será encerrada em ${troca} s.`
          : `Sua conta já está conectada em outro aparelho. A sessão anterior será encerrada em ${troca} s.`}</strong>
        : inativo <= 60 ? <strong>Saída por inatividade em {inativo} s.</strong> : null}
      <div className="d-flex gap-2 mt-2">
        {!locked && inativo <= 60 && <button className="btn btn-sm btn-primary" onClick={continueSession}>Continuar conectado</button>}
        <button className="btn btn-sm btn-outline-dark" onClick={() => void logout().catch(() => {})}>Sair agora</button>
      </div>
    </div>
  </div>;
}
