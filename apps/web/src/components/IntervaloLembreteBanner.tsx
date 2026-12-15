'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button, Modal } from 'react-bootstrap';
import { useIntervaloLembrete } from '@/contexts/IntervaloLembreteContext';
import { useAuth } from '@/contexts/AuthContext';
import { estadoAlertaIntervalo } from '@/lib/intervalo-alerta';
import styles from './IntervaloLembreteBanner.module.css';

const hora = (valor: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(valor));

export default function IntervaloLembreteBanner() {
  const { user } = useAuth();
  const { lembrete, dueAt, avisoLocal, agoraServidor, ponto } = useIntervaloLembrete();
  const { carregar, status, loading, online } = ponto;
  const [agora, setAgora] = useState(() => Date.now());
  const [reconciliado, setReconciliado] = useState(false);
  const chave = dueAt && status?.ultimoRegistro?.tipo === 'PAUSA' ? `intervalo-visto:${user?.id}:${user?.restauranteId}:${user?.impersonating}:${user?.impersonationSessionId ?? ''}:${status.ultimoRegistro.id}:${dueAt}` : null;
  const [reconhecido, setReconhecido] = useState<string | null>(null);
  const [consultado, setConsultado] = useState<string | null>(null);
  useEffect(() => {
    setReconhecido(chave && sessionStorage.getItem(chave) === '1' ? chave : null);
    setConsultado(chave);
  }, [chave]);
  const reconhecer = () => { if (chave) sessionStorage.setItem(chave, '1'); setReconhecido(chave); };
  useEffect(() => { const timer = window.setInterval(() => setAgora(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const local = !lembrete && avisoLocal === dueAt;
  const alerta = estadoAlertaIntervalo(dueAt ? Date.parse(dueAt) : NaN, agora + (local ? 0 : agoraServidor ?? 0));
  const vencido = alerta.fase === 'vencido';
  useEffect(() => {
    let active = true;
    const atualizar = () => {
      if (document.visibilityState !== 'visible') { setReconciliado(false); return; }
      setReconciliado(false);
      void carregar().then(ok => { if (active && ok) setReconciliado(true); });
    };
    document.addEventListener('visibilitychange', atualizar);
    return () => { active = false; document.removeEventListener('visibilitychange', atualizar); };
  }, [carregar]);
  useEffect(() => {
    if (!vencido || !chave || document.visibilityState !== 'visible') return;
    let active = true;
    setReconciliado(false);
    void carregar().then(ok => { if (active && ok) setReconciliado(true); });
    return () => { active = false; };
  }, [vencido, chave, carregar]);
  if (!dueAt || status?.ultimoRegistro?.tipo !== 'PAUSA' || alerta.fase === 'normal' || alerta.fase === 'indisponivel') return null;
  const mostrarModal = vencido && reconciliado && consultado === chave && reconhecido !== chave && !loading && online;
  return <>
    <aside className={`${styles.banner} ${vencido ? styles.vencido : styles.minuto}`} role="status" aria-live="polite">
      <strong>{vencido ? 'Seu intervalo acabou' : 'Falta 1 minuto para voltar'}</strong>
      <span>{vencido ? 'Retorno manual' : `${alerta.segundos}s restantes`} · {hora(dueAt)}{local ? ' · previsão local neste aparelho' : ' · horário confirmado pelo servidor'}</span>
    </aside>
    <Modal show={mostrarModal} onHide={reconhecer} centered size="lg" aria-labelledby="intervalo-alerta-titulo">
      <Modal.Header closeButton><Modal.Title id="intervalo-alerta-titulo">Seu intervalo acabou</Modal.Title></Modal.Header>
      <Modal.Body><p>Horário previsto: <time dateTime={dueAt}>{hora(dueAt)}</time>.</p><p>Nenhuma batida foi registrada automaticamente. Confira seu ponto quando voltar ao trabalho.</p></Modal.Body>
      <Modal.Footer><Button variant="secondary" onClick={reconhecer}>Entendi</Button><Link className="btn btn-primary" href="/collaborator/ponto" onClick={reconhecer}>Ir para Meu Ponto</Link></Modal.Footer>
    </Modal>
  </>;
}
