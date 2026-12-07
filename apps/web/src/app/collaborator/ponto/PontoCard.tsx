'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Modal, Spinner } from 'react-bootstrap';
import { TipoPonto } from './usePonto';
import styles from './PontoCard.module.css';
import { useIntervaloLembrete } from '@/contexts/IntervaloLembreteContext';

const labels: Record<TipoPonto, string> = { ENTRADA: 'Registrar entrada', PAUSA: 'Iniciar intervalo', RETORNO: 'Retornar do intervalo', SAIDA: 'Encerrar jornada' };
const fuso = 'America/Sao_Paulo';
const hora = (valor: string | number) => new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(valor));
const duracao = (ms: number) => { const m = Math.floor(Math.max(0, ms) / 60000); return `${String(Math.floor(m / 60)).padStart(2, '0')}h ${String(m % 60).padStart(2, '0')}m`; };

export default function PontoCard() {
  const { dueAt, agoraServidor, ponto } = useIntervaloLembrete();
  const [confirmar, setConfirmar] = useState(false);
  const registros = ponto.status?.registrosHoje ?? [];
  let trabalho = 0, pausa = 0;
  registros.forEach((registro, i) => {
    const fim = registros[i + 1]?.registradoEm;
    const delta = Math.max(0, (fim ? Date.parse(fim) : ponto.agora ?? Date.parse(registro.registradoEm)) - Date.parse(registro.registradoEm));
    if (registro.tipo === 'ENTRADA' || registro.tipo === 'RETORNO') trabalho += delta;
    if (registro.tipo === 'PAUSA') pausa += delta;
  });
  const estado = !ponto.status ? 'Estado indisponível' : !ponto.status.ultimoRegistro ? 'Fora do expediente' : ponto.status.jornadaEncerrada ? 'Jornada encerrada' : ponto.status.ultimoRegistro.tipo === 'PAUSA' ? 'Em intervalo' : 'Trabalhando';
  const espera = ponto.status?.ultimoRegistro && ponto.agora !== null ? Math.max(0, Math.ceil((Date.parse(ponto.status.ultimoRegistro.registradoEm) + 60000 - ponto.agora) / 1000)) : 0;
  const acao = (['RETORNO', 'PAUSA', 'ENTRADA', 'SAIDA'] as TipoPonto[]).find(tipo => ponto.status?.tiposDisponiveis.includes(tipo));
  const saidaBloqueada = ponto.loading || ponto.registrando || !ponto.online || !ponto.status?.tiposDisponiveis.includes('SAIDA');
  const agir = (tipo: TipoPonto) => tipo === 'SAIDA' ? setConfirmar(true) : void ponto.registrar(tipo);
  const confirmarSaida = () => {
    if (ponto.loading || ponto.registrando || !ponto.online || !ponto.status?.tiposDisponiveis.includes('SAIDA')) return;
    setConfirmar(false); void ponto.registrar('SAIDA');
  };
  return <section className={styles.card} aria-labelledby="ponto-resumo-titulo">
    <div className={styles.header}><div><small>Próxima ação</small><h2 id="ponto-resumo-titulo">Meu ponto</h2></div><strong>{estado}</strong></div>
    {!ponto.online && <p role="alert" className={styles.alert}>Conexão indisponível. Nenhuma batida será enviada ou reenviada automaticamente.</p>}
    {ponto.erro && <p role="alert" className={styles.alert}>{ponto.erro} <Button size="sm" disabled={!ponto.online || ponto.loading} onClick={() => void ponto.carregar()}>Atualizar jornada</Button></p>}
    {ponto.sucesso && <p role="status">{ponto.sucesso}</p>}
    {ponto.loading ? <p role="status"><Spinner size="sm" /> Carregando jornada…</p> : <>
      <time className={styles.clock}>{ponto.agora === null ? '--:--:--' : hora(ponto.agora)}</time>
      <div className={styles.metrics}><span>Trabalhado <strong>{duracao(trabalho)}</strong></span><span>Intervalo <strong>{duracao(pausa)}</strong></span>{dueAt && ponto.agora !== null && agoraServidor !== null && <span>Lembrete <strong>{Math.max(0, Math.ceil((Date.parse(dueAt) - (ponto.agora + agoraServidor)) / 60000))} min</strong></span>}</div>
      <div className={styles.actions}>{acao && <Button disabled={ponto.registrando || !ponto.online} variant={acao === 'SAIDA' ? 'outline-danger' : 'primary'} onClick={() => agir(acao)}>{labels[acao]}</Button>}</div>
      {espera > 0 && <small>Estimativa: {espera}s. Antirrajada de 60 segundos validada pelo servidor.</small>}
    </>}
    <footer><span>Somente o horário confirmado pelo servidor vale como registro.</span><Link href="/collaborator/ponto">Ver detalhes</Link></footer>
    <Modal show={confirmar} onHide={() => setConfirmar(false)} centered aria-labelledby="card-confirmar-saida"><Modal.Header closeButton><Modal.Title id="card-confirmar-saida">Encerrar jornada?</Modal.Title></Modal.Header><Modal.Body>Confirme a saída. O horário será registrado pelo servidor.</Modal.Body><Modal.Footer><Button autoFocus variant="secondary" onClick={() => setConfirmar(false)}>Cancelar</Button><Button variant="danger" disabled={saidaBloqueada} onClick={confirmarSaida}>Confirmar saída</Button></Modal.Footer></Modal>
  </section>;
}
