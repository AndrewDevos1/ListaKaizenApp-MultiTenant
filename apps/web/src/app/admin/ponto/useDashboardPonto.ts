import { useEffect, useRef, useState } from 'react';
import type { DashboardPonto } from 'shared';
import api, { getApiErrorStatus } from '@/lib/api';

type Foto = { quadro: DashboardPonto; recebido: number };

// O painel é remontado quando muda a identidade ou o restaurante.
export function useDashboardPonto(restauranteId: number) {
  const [foto, setFoto] = useState<Foto | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [relogio, setRelogio] = useState(0);
  const atualizar = useRef(() => {});

  useEffect(() => {
    let atual: AbortController | null = null;
    const parar = () => {
      atual?.abort();
      atual = null;
      setOcupado(false);
    };
    const offline = () => {
      parar();
      setErro('Sem conexão.');
    };
    const consultar = async () => {
      if (document.hidden || atual) return;
      if (!navigator.onLine) return offline();
      const pedido = new AbortController();
      atual = pedido;
      setOcupado(true);
      try {
        const { data } = await api.get<DashboardPonto>('/v1/admin/espelho-ponto/dashboard', {
          params: { restauranteId }, signal: pedido.signal, timeout: 12_000,
        });
        if (pedido.signal.aborted) return;
        if (data.restauranteId !== restauranteId || !Array.isArray(data.pessoas) || !Number.isFinite(data.agora)) {
          setFoto(null);
          setErro('Não foi possível confirmar o restaurante.');
          return;
        }
        const recebido = performance.now();
        setFoto({ quadro: data, recebido });
        setRelogio(recebido);
        setErro('');
      } catch (erro) {
        if (pedido.signal.aborted) return;
        const status = getApiErrorStatus(erro);
        if (status === 401 || status === 403) {
          setFoto(null);
          setErro('Acesso ao painel indisponível para este restaurante.');
        } else setErro('Não foi possível atualizar o painel.');
      } finally {
        if (atual === pedido) {
          atual = null;
          setOcupado(false);
        }
      }
    };
    const visibilidade = () => document.hidden ? parar() : void consultar();
    atualizar.current = consultar;
    void consultar();
    const sincronizar = window.setInterval(consultar, 15_000);
    const tic = window.setInterval(() => { if (!document.hidden) setRelogio(performance.now()); }, 1000);
    document.addEventListener('visibilitychange', visibilidade);
    window.addEventListener('focus', consultar);
    window.addEventListener('online', consultar);
    window.addEventListener('offline', offline);
    return () => {
      atual?.abort();
      atual = null;
      window.clearInterval(sincronizar);
      window.clearInterval(tic);
      document.removeEventListener('visibilitychange', visibilidade);
      window.removeEventListener('focus', consultar);
      window.removeEventListener('online', consultar);
      window.removeEventListener('offline', offline);
    };
  }, [restauranteId]);

  const quadro = foto?.quadro;
  const agora = foto ? foto.quadro.agora + Math.max(0, relogio - foto.recebido) : 0;
  // O relógio continua. Com falha, os detalhes ficam no instante confirmado pelo servidor.
  return { quadro, agora, referencia: erro && quadro ? quadro.agora : agora, erro, ocupado, atualizar: () => atualizar.current() };
}
