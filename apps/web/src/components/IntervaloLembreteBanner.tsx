'use client';

import { useEffect, useState } from 'react';
import { Button } from 'react-bootstrap';
import { useIntervaloLembrete } from '@/contexts/IntervaloLembreteContext';
import styles from './IntervaloLembreteBanner.module.css';

const hora = (valor: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(valor));

export default function IntervaloLembreteBanner() {
  const { lembrete, agoraServidor, dispensar, reconciliar, ponto } = useIntervaloLembrete();
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setAgora(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  if (!lembrete || agoraServidor === null || agora + agoraServidor < Date.parse(lembrete.dueAt)) return null;
  const retornar = async () => { if (await ponto.registrar('RETORNO')) await reconciliar(); };
  return <aside className={styles.banner} role="alert" aria-live="assertive">
    <div><strong>Seu intervalo previsto terminou</strong><span>Horário previsto: <time dateTime={lembrete.dueAt}>{hora(lembrete.dueAt)}</time>. O retorno continua manual.</span></div>
    <div className={styles.actions}><Button variant="light" onClick={dispensar}>Entendi</Button><Button disabled={ponto.registrando || !ponto.online || !ponto.status?.tiposDisponiveis.includes('RETORNO')} onClick={() => void retornar()}>{ponto.registrando ? 'Registrando…' : 'Registrar retorno'}</Button></div>
  </aside>;
}
