'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import api, { getApiErrorMessage, getApiErrorStatus } from '@/lib/api';

export type TipoPonto = 'ENTRADA' | 'PAUSA' | 'RETORNO' | 'SAIDA';
export type RegistroPonto = { id: number; tipo: TipoPonto; versao?: number; registradoEm: string; dataOperacional: string };
export type StatusPonto = { ultimoRegistro: RegistroPonto | null; tiposDisponiveis: TipoPonto[]; jornadaEncerrada: boolean; registrosHoje: RegistroPonto[] };

export function usePonto(identityKey = '', formatarSucesso: (registro: RegistroPonto) => string = registro => `Batida confirmada pelo servidor: ${registro.tipo}.`) {
  const [status, setStatus] = useState<StatusPonto | null>(null);
  const [loading, setLoading] = useState(true);
  const [registrando, setRegistrando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [agora, setAgora] = useState<number | null>(null);
  const [sucesso, setSucesso] = useState('');
  const ocupado = useRef(false);
  const ocupadoGeneration = useRef<number | null>(null);
  const ativo = useRef(true);
  const identityRef = useRef(identityKey);
  const generation = useRef(0);
  const invalidar = useCallback(() => { generation.current++; }, []);
  useEffect(() => {
    identityRef.current = identityKey;
    generation.current++;
    ocupado.current = false;
    ocupadoGeneration.current = null;
  }, [identityKey]);

  const carregar = useCallback(async (aposRegistro = false, avisoVigente?: () => boolean) => {
    if (ocupado.current && !aposRegistro) return false;
    const identidade = identityRef.current;
    const atual = ++generation.current;
    setLoading(true);
    try {
      setErro(null);
      const consultar = () => api.get<StatusPonto>('/v1/collaborator/ponto/status');
      const { data } = await consultar().catch(async error => {
        // Uma única nova consulta do aviso. Nunca repetir a batida nem uma recusa de acesso.
        if (!avisoVigente || ![0, 500, 502, 503, 504].includes(getApiErrorStatus(error) ?? 0)) throw error;
        await new Promise(resolve => window.setTimeout(resolve, 1000));
        if (!ativo.current || atual !== generation.current || identidade !== identityRef.current || !avisoVigente()) throw error;
        return consultar();
      });
      if (ativo.current && identidade === identityRef.current && atual === generation.current) { setStatus(data); return true; }
      return false;
    } catch (error) {
      if (ativo.current && identidade === identityRef.current && atual === generation.current) {
        setStatus(null);
        setErro(getApiErrorMessage(error, 'Não foi possível carregar o ponto. Atualize antes de registrar.'));
      }
      return false;
    } finally { if (ativo.current && identidade === identityRef.current && atual === generation.current) setLoading(false); }
  }, [identityKey]);

  useEffect(() => {
    ativo.current = true;
    generation.current++; setStatus(null); setSucesso(''); setErro(null); ocupado.current = false; setRegistrando(false);
    void carregar();
    const offline = () => { generation.current++; setOnline(false); setStatus(null); setLoading(false); };
    const online = () => { setOnline(true); void carregar(); };
    setOnline(navigator.onLine);
    window.addEventListener('offline', offline); window.addEventListener('online', online);
    return () => { ativo.current = false; invalidar(); window.removeEventListener('offline', offline); window.removeEventListener('online', online); };
  }, [carregar, invalidar]);
  useEffect(() => { setAgora(Date.now()); const timer = setInterval(() => setAgora(Date.now()), 1000); return () => clearInterval(timer); }, []);

  const registrar = async (tipo: TipoPonto) => {
    if (ocupado.current || loading || !online || !status?.tiposDisponiveis.includes(tipo)) return false;
    const identidade = identityRef.current;
    const atual = ++generation.current;
    ocupado.current = true; ocupadoGeneration.current = atual; setRegistrando(true); setErro(null); setSucesso('');
    try {
      const { data } = await api.post<{ registro: RegistroPonto }>('/v1/collaborator/ponto/registrar', { tipo });
      if (!ativo.current || identidade !== identityRef.current || atual !== generation.current) return false;
      setSucesso(formatarSucesso(data.registro));
      await carregar(true); return true;
    } catch (error) {
      if (ativo.current && identidade === identityRef.current && atual === generation.current) { setStatus(null); setErro(getApiErrorMessage(error, 'Não foi possível confirmar a batida.')); }
      return false;
    } finally {
      if (ocupadoGeneration.current === atual) { ocupado.current = false; ocupadoGeneration.current = null; }
      if (ativo.current && identidade === identityRef.current && ocupadoGeneration.current === null) setRegistrando(false);
    }
  };

  return { status, loading, registrando, erro, online, agora, sucesso, carregar, registrar, setErro, setSucesso };
}
