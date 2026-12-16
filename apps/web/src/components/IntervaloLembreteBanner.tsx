'use client';

import { useEffect, useState } from 'react';
import { FiClock } from 'react-icons/fi';
import Link from 'next/link';
import { Button, Modal } from 'react-bootstrap';
import { useIntervaloLembrete } from '@/contexts/IntervaloLembreteContext';
import { useAuth } from '@/contexts/AuthContext';
import { estadoAlertaIntervalo } from '@/lib/intervalo-alerta';
import styles from './IntervaloLembreteBanner.module.css';

const hora = (valor: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(valor));

export default function IntervaloLembreteBanner() {
  const { user } = useAuth();
  const { identidadeLocal, lembrete, dueAt, avisoLocal, agoraServidor, ponto } = useIntervaloLembrete();
  const { carregar, status, loading, online } = ponto;
  const [agora, setAgora] = useState(() => Date.now());
  const [reconciliado, setReconciliado] = useState<string | null>(null);
  const chave = dueAt && status?.ultimoRegistro?.tipo === 'PAUSA' ? `intervalo-visto:${identidadeLocal}:${status.ultimoRegistro.id}:${status.ultimoRegistro.versao ?? ''}:${dueAt}` : null;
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
  const etapa = chave && (vencido || alerta.fase === 'minuto') ? `${chave}:${alerta.fase}` : null;
  useEffect(() => {
    // Revalidar também no aviso laranja. A pausa ou a sessão assistida pode
    // ter acabado enquanto a aba estava aberta em outra tela.
    let revisao = 0;
    const atualizar = () => {
      const pedido = ++revisao;
      setReconciliado(null);
      if (!online || document.visibilityState !== 'visible') return;
      const vigente = () => revisao === pedido && document.visibilityState === 'visible';
      void carregar(false, etapa ? vigente : undefined).then(ok => {
        if (ok && vigente()) setReconciliado(etapa);
      });
    };
    if (etapa) atualizar();
    document.addEventListener('visibilitychange', atualizar);
    return () => { revisao++; document.removeEventListener('visibilitychange', atualizar); };
  }, [etapa, carregar, online]);
  if (!dueAt || !etapa || etapa !== reconciliado || !online) return null;
  const mostrarModal = vencido && consultado === chave && reconhecido !== chave && !loading;
  return <>
    <aside className={`${styles.banner} ${vencido ? styles.vencido : styles.minuto}`} role="status" aria-live="polite">
      <strong><FiClock aria-hidden="true" /> {vencido ? 'Seu intervalo acabou' : 'Falta 1 minuto para voltar'}</strong>
      <span>{user?.impersonating && 'Simulação · '}{vencido ? 'Retorno manual' : <span aria-hidden="true">{alerta.segundos}s restantes</span>} · {hora(dueAt)}{local ? ' · previsão local neste aparelho' : ' · horário confirmado pelo servidor'}</span>
    </aside>
    <Modal animation={false} dialogClassName={styles.alerta} show={mostrarModal} onHide={reconhecer} centered size="lg" aria-labelledby="intervalo-alerta-titulo">
      <Modal.Header closeButton closeLabel="Fechar"><Modal.Title id="intervalo-alerta-titulo">Seu intervalo acabou</Modal.Title></Modal.Header>
      <Modal.Body>{user?.impersonating && <p>Simulação local durante a personificação.</p>}<p>Horário previsto: <time dateTime={dueAt}>{hora(dueAt)}</time>.</p><p>Nenhuma batida foi registrada automaticamente. Confira seu ponto quando voltar ao trabalho.</p></Modal.Body>
      <Modal.Footer><Button variant="secondary" onClick={reconhecer}>Entendi</Button><Link className="btn btn-primary" href="/collaborator/ponto" onClick={reconhecer}>Ir para Meu Ponto</Link></Modal.Footer>
    </Modal>
  </>;
}
