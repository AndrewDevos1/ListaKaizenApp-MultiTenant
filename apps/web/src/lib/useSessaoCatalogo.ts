import { useEffect } from 'react';
import { CanceledError } from 'axios';
import type { AuthUser } from 'shared';
import api, { currentSession } from './api';

const tokenAtual = () => localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken');

function mesmaConta(user: AuthUser) {
  try {
    const storage = localStorage.getItem('accessToken') ? localStorage : sessionStorage;
    const conta = JSON.parse(storage.getItem('user') ?? 'null') as AuthUser | null;
    return conta?.id === user.id && conta.role === user.role && conta.restauranteId === user.restauranteId &&
      Boolean(conta.impersonating) === Boolean(user.impersonating) &&
      conta.impersonationSessionId === user.impersonationSessionId;
  } catch { return false; }
}

// O cliente HTTP relê a credencial a cada envio. Um formulário aberto não pode
// herdar o login persistente de outra aba, mesmo antes do evento storage.
export function useSessaoCatalogo(user: AuthUser | null) {
  useEffect(() => {
    if (!user) return;
    const token = tokenAtual();
    const sid = currentSession()?.id;
    let invalidada = false;
    const verificar = () => {
      if (!invalidada && (!token || (token !== tokenAtual() && (!sid || sid !== currentSession()?.id)) || !mesmaConta(user))) {
        invalidada = true;
        window.location.replace('/');
      }
      return !invalidada;
    };
    const id = api.interceptors.request.use(config => {
      if (/^\/v1\/(listas|collaborator\/listas|items\/catalogo-listas|areas|admin\/grupos-listas)(\/|$)/.test(config.url ?? '') && !verificar()) {
        throw new CanceledError('A sessão mudou. Abra a lista novamente.');
      }
      return config;
    });
    verificar();
    window.addEventListener('storage', verificar);
    return () => {
      window.removeEventListener('storage', verificar);
      api.interceptors.request.eject(id);
    };
  }, [user]);
}
