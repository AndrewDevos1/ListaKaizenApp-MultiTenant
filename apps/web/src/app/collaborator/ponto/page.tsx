'use client';

import { rotuloPonto } from '@/lib/rotulos';
import { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Container, Modal, Spinner } from 'react-bootstrap';
import Link from 'next/link';
import api, { getApiErrorMessage } from '@/lib/api';
import styles from './page.module.css';
import { calcularIntervaloVisual, formatarContagemIntervalo } from './intervalo-visual';
import { TipoPonto } from './usePonto';
import { estadoAlertaIntervalo } from '@/lib/intervalo-alerta';
import { useAuth } from '@/contexts/AuthContext';
import { useIntervaloLembrete } from '@/contexts/IntervaloLembreteContext';
const labels: Record<TipoPonto, string> = {
  ENTRADA: 'Registrar entrada', PAUSA: 'Iniciar intervalo',
  RETORNO: 'Retornar do intervalo', SAIDA: 'Encerrar jornada',
};
type DiaEscala = { data: string; minutosPrevistos: number; intervaloPrevistoMinutos?: number | null; modalidadeIntervalo?: string | null; intervaloMinimoMinutos?: number | null; intervaloReferenciaMinutos?: number | null; intervaloMaximoMinutos?: number | null; fonteJornada: string | null; excecao: boolean; overnight: boolean };
const fuso = 'America/Sao_Paulo';
function dataIso(valor: number) {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(valor));
  return ['year', 'month', 'day'].map(tipo => partes.find(p => p.type === tipo)?.value).join('-');
}
function hora(valor: string | number) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(valor));
}
function dataCivil(valor: string | number) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(valor));
}
function duracao(ms: number) {
  const minutos = Math.floor(Math.max(0, ms) / 60000);
  return `${String(Math.floor(minutos / 60)).padStart(2, '0')}h ${String(minutos % 60).padStart(2, '0')}m`;
}

export default function PontoPage() {
  const { user } = useAuth();
  const { push, lembrete, dueAt, agoraServidor, avisoLocal, registrarAvisoLocal, reconciliar, ponto } = useIntervaloLembrete();
  const { status, loading, registrando, erro, online, agora, sucesso, carregar, registrar, setErro, setSucesso } = ponto;
  const [confirmarSaida, setConfirmarSaida] = useState(false);
  const [escala, setEscala] = useState<DiaEscala | null>(null);
  const [escalaErro, setEscalaErro] = useState(false);
  const [escalaLoading, setEscalaLoading] = useState(false);
  const [lembreteLoading, setLembreteLoading] = useState(false);
  const [duracaoEscolhida, setDuracaoEscolhida] = useState<string | null>(null);
  const [lembreteAtivo, setLembreteAtivo] = useState<string | null>(null);
  const [idAparelhoOperador, setIdAparelhoOperador] = useState('');
  const identidadeTeste = `${user?.id ?? ''}:${user?.restauranteId ?? ''}:${user?.impersonating ?? ''}`;
  const identidadeTesteRef = useRef(identidadeTeste);
  useEffect(() => { identidadeTesteRef.current = identidadeTeste; }, [identidadeTeste]);
  const [consentiuTeste, setConsentiuTeste] = useState(false);
  const [testeLoading, setTesteLoading] = useState(false);
  const [testeResultado, setTesteResultado] = useState('');
  useEffect(() => { setIdAparelhoOperador(''); setConsentiuTeste(false); setTesteResultado(''); setTesteLoading(false); }, [identidadeTeste]);
  const { state: pushState, subscriptionId, error: pushErro, subscribeWithId } = push;
  const consulta = useRef(0);
  const pausaAtual = useRef<number | null>(null);
  const ativo = useRef(true);
  useEffect(() => () => { ativo.current = false; consulta.current++; }, []);
  useEffect(() => { consulta.current++; pausaAtual.current = status?.ultimoRegistro?.tipo === 'PAUSA' ? status.ultimoRegistro.id : null; }, [status]);
  const espera = status?.ultimoRegistro && agora !== null
    ? Math.max(0, Math.ceil((Date.parse(status.ultimoRegistro.registradoEm) + 60000 - agora) / 1000)) : 0;
  const registrarPonto = async (tipo: TipoPonto) => {
    setConfirmarSaida(false);
    await registrar(tipo);
  };
  const testarOperador = async () => {
    const id = Number(idAparelhoOperador);
    if (!user?.impersonating || !consentiuTeste || !Number.isSafeInteger(id) || id < 1 || testeLoading) return;
    const identidade = identidadeTesteRef.current;
    setTesteLoading(true); setTesteResultado('');
    try {
      const { data } = await api.post<{ providerAccepted: boolean; delivered: false }>('/v1/push/operator-test', { subscriptionId: id, consent: true });
      if (identidadeTesteRef.current === identidade) setTesteResultado(data.providerAccepted ? 'Teste aceito pelo provedor. Confirme no aparelho do operador; entrega não comprovada.' : 'Provedor não aceitou o teste. Nenhum lembrete real foi enviado.');
    } catch (error) { if (identidadeTesteRef.current === identidade) setTesteResultado(getApiErrorMessage(error, 'Teste indisponível. Confira a sessão e o aparelho do operador.')); }
    finally { if (identidadeTesteRef.current === identidade) { setTesteLoading(false); setConsentiuTeste(false); } }
  };
  const agendarLembrete = async () => {
    const pausa = status?.ultimoRegistro;
    if (user?.impersonating || !pausa || pausa.tipo !== 'PAUSA' || lembreteLoading || !online || !intervaloVisual || !duracaoValida) return;
    const pausaId = pausa.id;
    const vigente = () => ativo.current && pausaAtual.current === pausaId;
    setLembreteLoading(true); setErro(null);
    try {
      const id = subscriptionId ?? await subscribeWithId();
      if (!id || !vigente()) return;
      const { data } = await api.post<{ dueAt: string }>('/v1/collaborator/ponto/intervalo/lembrete', { pausaId: pausa.id, subscriptionId: id, ...(flexivel ? { duracaoMinutos: duracaoLembrete } : {}) });
      if (!vigente()) return;
      setLembreteAtivo(data.dueAt);
      registrarAvisoLocal(data.dueAt);
      setSucesso(`Lembrete confirmado neste aparelho para ${hora(data.dueAt)}. A volta continua manual.`);
      await reconciliar();
    } catch (error) { if (vigente()) setErro(getApiErrorMessage(error, 'Não foi possível ativar o lembrete neste aparelho.')); }
    finally { if (vigente()) setLembreteLoading(false); }
  };
  useEffect(() => { setLembreteAtivo(null); setDuracaoEscolhida(null); setLembreteLoading(false); }, [status]);
  const flexivel = escala?.modalidadeIntervalo === 'DURACAO_FLEXIVEL';
  const duracaoInicial = dueAt && status?.ultimoRegistro?.tipo === 'PAUSA'
    ? (Date.parse(dueAt) - Date.parse(status.ultimoRegistro.registradoEm)) / 60000
    : escala?.intervaloReferenciaMinutos;
  const duracaoLembrete = duracaoEscolhida === null ? duracaoInicial : Number(duracaoEscolhida);
  const duracaoValida = !flexivel || (Number.isInteger(duracaoLembrete) && duracaoLembrete! > 0 && escala?.intervaloMinimoMinutos != null && escala?.intervaloMaximoMinutos != null && duracaoLembrete! >= escala.intervaloMinimoMinutos && duracaoLembrete! <= escala.intervaloMaximoMinutos);
  const registros = status?.registrosHoje ?? [];
  let trabalho = 0, pausa = 0;
  registros.forEach((registro, i) => {
    const fim = registros[i + 1]?.registradoEm;
    const delta = Math.max(0, (fim ? Date.parse(fim) : agora ?? Date.parse(registro.registradoEm)) - Date.parse(registro.registradoEm));
    if (registro.tipo === 'ENTRADA' || registro.tipo === 'RETORNO') trabalho += delta;
    if (registro.tipo === 'PAUSA') pausa += delta;
  });
  const estado = !status ? 'Estado indisponível' : !status.ultimoRegistro ? 'Fora do expediente' : status.jornadaEncerrada ? 'Jornada encerrada' : status.ultimoRegistro.tipo === 'PAUSA' ? 'Em intervalo' : 'Trabalhando';
  const operacional = registros[0]?.dataOperacional.slice(0, 10);
  const diaEscala = operacional ?? (agora === null ? null : dataIso(agora));
  useEffect(() => {
    let vigente = true;
    setEscala(null); setEscalaErro(false);
    if (!diaEscala || !status || !online) { setEscalaLoading(false); return; }
    setEscalaLoading(true);
    api.get<{ dias: DiaEscala[] }>('/v1/collaborator/espelho-ponto', { params: { competencia: diaEscala.slice(0, 7) } })
      .then(({ data }) => { if (vigente) setEscala(data.dias.find(dia => dia.data === diaEscala) ?? null); })
      .catch(() => { if (vigente) setEscalaErro(true); })
      .finally(() => { if (vigente) setEscalaLoading(false); });
    return () => { vigente = false; };
  }, [diaEscala, status, online]);
  const intervaloVisual = estado === 'Em intervalo' && status?.ultimoRegistro && agora !== null && !escalaLoading && !escalaErro && escala?.data === diaEscala
    ? calcularIntervaloVisual(status.ultimoRegistro.registradoEm, escala?.intervaloPrevistoMinutos, agora) : null;
  const retornoLocal = intervaloVisual?.retornoPrevisto ?? null;
  const destino = dueAt ? Date.parse(dueAt) : retornoLocal;
  const contagem = destino !== null && agora !== null
    ? estadoAlertaIntervalo(destino, agora + (lembrete ? agoraServidor ?? 0 : 0)) : null;
  return (
    <Container className={`py-4 ${styles.page}`}>
      <header className="mb-4"><small className="text-muted">Sua jornada, com clareza</small><h1 className="h2">Meu ponto</h1><p>Acompanhe seu turno e registre o próximo passo.</p></header>
      {!online && <Alert variant="warning" role="alert">Conexão indisponível. Nenhuma batida será enviada ou reenviada automaticamente.</Alert>}
      {sucesso && <Alert variant="success" role="status">{sucesso}</Alert>}
      {erro && <Alert variant="danger" role="alert">{erro} Atualize o estado antes de tentar novamente. <Button disabled={loading || registrando || !online} onClick={() => void carregar()}>Atualizar jornada</Button></Alert>}
      {registrando && <p role="status">Aguardando confirmação do servidor…</p>}
      {user?.impersonating && <section aria-label="Teste isolado do operador" className="border rounded p-3 mb-3">
        <h2 className="h5">Testar lembrete no aparelho do operador</h2>
        <p>Selecione somente uma inscrição própria do SUPER_ADMIN em aparelho sob seu controle e com consentimento da pessoa que o utiliza. Esta sessão não inscreve o colaborador nem registra ponto. O teste é imediato e não simula um intervalo de 30 minutos.</p>
        <label htmlFor="aparelho-operador">ID do aparelho do operador</label>
        <input id="aparelho-operador" className="form-control" inputMode="numeric" value={idAparelhoOperador} onChange={event => { setIdAparelhoOperador(event.target.value); setConsentiuTeste(false); }} />
        <label className="d-block mt-2"><input type="checkbox" checked={consentiuTeste} onChange={event => setConsentiuTeste(event.target.checked)} /> Confirmo consentimento para enviar uma notificação de teste ao aparelho do operador identificado acima.</label>
        <Button className="mt-2" disabled={testeLoading || !online || !consentiuTeste || !/^[1-9]\d*$/.test(idAparelhoOperador)} onClick={() => void testarOperador()}>{testeLoading ? 'Testando…' : 'Enviar teste isolado'}</Button>
        {testeResultado && <p role="status" className="mt-2">{testeResultado}</p>}
      </section>}
      {loading ? <div role="status"><Spinner animation="border" /> Carregando jornada…</div> : <div className={styles.grid}>
        <Card><Card.Body>
          <div className="d-flex justify-content-between gap-2 flex-wrap"><span>Relógio informativo</span><Badge bg="secondary">{estado}</Badge></div>
          <div className={styles.clock} aria-live="off">{agora === null ? '--:--:--' : hora(agora)}</div>
          <p>{agora === null ? '—' : dataCivil(agora)}<br /><small className="text-muted">America/Sao_Paulo · horário do dispositivo</small></p>
          <div className={styles.metrics} aria-live="off"><div>Tempo trabalhado<strong>{status ? duracao(trabalho) : '—'}</strong></div><div>Intervalo acumulado<strong>{status ? duracao(pausa) : '—'}</strong></div></div>
          <p className="small text-muted">Tempos informativos calculados das batidas; apuração oficial no espelho mensal.</p>
          {!status?.jornadaEncerrada && registros[0] && agora !== null && agora - Date.parse(registros[0].registradoEm) > 86400000 && <Alert variant="warning">Jornada incompleta: aberta há mais de 24h. Confira o histórico; nenhuma saída automática.</Alert>}
          {estado === 'Em intervalo' && !registrando && <section className="border rounded p-3 mb-3" aria-labelledby="intervalo-previsto-titulo">
            <h2 id="intervalo-previsto-titulo" className="h5">Seu intervalo previsto</h2>
            {escalaLoading ? <p role="status" className="mb-0">Consultando duração prevista…</p> : intervaloVisual ? <>
              <p className="mb-1">Referência administrativa: {flexivel ? <>faixa flexível de {escala?.intervaloMinimoMinutos} a {escala?.intervaloMaximoMinutos} min; referência {escala?.intervaloReferenciaMinutos} min.</> : <>{intervaloVisual.minutosPrevistos} min na jornada atribuída.</>}</p>
              <div className="h2 fw-bold mb-1" aria-live="off" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatarContagemIntervalo(contagem?.segundos ?? intervaloVisual.segundosRestantes)}</div>
              <p className="mb-1">Retorno escolhido: <time dateTime={dueAt ?? new Date(intervaloVisual.retornoPrevisto).toISOString()}>{dataCivil(dueAt ?? intervaloVisual.retornoPrevisto)} · {hora(dueAt ?? intervaloVisual.retornoPrevisto)}</time></p>
              {lembrete || lembreteAtivo ? <p role="status" className="mb-1">Lembrete ativo neste aparelho para {hora(dueAt ?? lembreteAtivo!)}.</p> : <>
                {flexivel && <div className="mb-2"><label htmlFor="duracao-lembrete">Duração do lembrete (minutos)</label><input id="duracao-lembrete" className="form-control" type="number" min={escala?.intervaloMinimoMinutos ?? undefined} max={escala?.intervaloMaximoMinutos ?? undefined} step={1} value={duracaoEscolhida ?? duracaoInicial ?? ''} disabled={lembreteLoading} onChange={(event) => setDuracaoEscolhida(event.target.value)} aria-describedby="duracao-lembrete-ajuda" /><small id="duracao-lembrete-ajuda">Contado desde a pausa registrada. A referência acima não muda; o retorno continua manual.</small></div>}
                <Button size="sm" disabled={lembreteLoading || pushState === 'loading' || pushState === 'unsupported' || pushState === 'denied' || user?.impersonating || !online || !duracaoValida} onClick={() => void agendarLembrete()}>{lembreteLoading || pushState === 'loading' ? 'Ativando…' : 'Lembrar neste aparelho'}</Button>
                {pushState === 'denied' && <p className="small text-muted mt-2 mb-0">Notificações bloqueadas. Para receber avisos do aparelho, permita notificações nas configurações do site.</p>}
                {pushState === 'unsupported' && <p className="small text-muted mt-2 mb-0">Push indisponível neste aparelho. O aviso local funciona apenas com o app aberto.</p>}
                {avisoLocal && avisoLocal === dueAt && <p role="status">Aviso local ativo nesta aba para {hora(avisoLocal)}. {user?.impersonating ? 'Simulação válida enquanto durar a personificação.' : 'Mantenha a aba aberta para ver o alerta.'}</p>}
                {!avisoLocal && <Button size="sm" variant="outline-warning" disabled={!online || !duracaoValida} onClick={() => registrarAvisoLocal(new Date((status?.ultimoRegistro ? Date.parse(status.ultimoRegistro.registradoEm) : 0) + (flexivel ? duracaoLembrete ?? 0 : intervaloVisual.minutosPrevistos) * 60000).toISOString())}>Ativar aviso local com app aberto</Button>}
                {pushErro && <p className="small text-muted mt-2 mb-0">{pushErro}</p>}
              </>}
              {contagem?.fase === 'vencido' && <p role="status" className="mb-1">Tempo previsto concluído. Registre o retorno quando voltar ao trabalho.</p>}
              <small className="text-muted">Contagem informativa pelo relógio do dispositivo. Nenhuma batida automática.</small>
            </> : <p className="mb-0 text-muted">Duração prevista indisponível para este intervalo. Registre o retorno normalmente.</p>}
          </section>}
          <div className={styles.actions}>{status?.tiposDisponiveis.map(tipo => <Button key={tipo} disabled={registrando || loading || !online} onClick={() => tipo === 'SAIDA' ? setConfirmarSaida(true) : void registrarPonto(tipo)} variant={tipo === 'SAIDA' ? 'outline-danger' : 'primary'}>{labels[tipo]}</Button>)}</div>
          {espera > 0 && <p className="mt-3" aria-live="off">Estimativa informativa: {espera}s para a próxima batida, conforme o relógio do dispositivo. Antirrajada de 60 segundos validada pelo servidor.</p>}
          <p className="small text-muted mt-3 mb-0">Somente o horário confirmado pelo servidor vale como registro.</p>
        </Card.Body></Card>
        <div><Card className="mb-3"><Card.Body><h2 className="h5">Escala prevista</h2>
            {escalaLoading ? <p role="status">Consultando previsão…</p> : escalaErro ? <p>Previsão indisponível por falha na consulta. Atualize antes de ativar lembretes.</p> : escala && (escala.fonteJornada || escala.excecao) ? <><p>{`${duracao(escala.minutosPrevistos * 60000)} previstas`}</p>{escala.overnight && <p>Turno noturno · atravessa meia-noite</p>}{escala.intervaloPrevistoMinutos == null && <p>Esta jornada não tem intervalo previsto; o lembrete fica indisponível. Registre pausa e retorno normalmente.</p>}</> : <p>Jornada livre: não há referência atribuída para esta data. Você pode registrar normalmente entrada, pausa, retorno e saída.</p>}
            <small className="text-muted">Horários de entrada e saída não disponíveis nesta consulta. Nenhum horário foi estimado.</small></Card.Body></Card>
          <Card><Card.Body><h2 className="h5">Sua jornada</h2><nav className={styles.links} aria-label="Consultas de ponto"><Link href="/collaborator/espelho-ponto">Espelho mensal e histórico</Link><Link href="/collaborator/banco-horas">Banco de horas</Link></nav></Card.Body></Card>
        </div>
        <Card className={styles.timeline}><Card.Body><h2 className="h5">Linha do tempo</h2><p>Data operacional: {operacional ? operacional.split('-').reverse().join('/') : 'Nenhuma jornada registrada'}</p>
          <ol className="list-unstyled mb-0">{registros.map(registro => <li key={registro.id} className={styles.entry}><strong>{rotuloPonto(registro.tipo)}</strong><time dateTime={registro.registradoEm}>{dataCivil(registro.registradoEm)} · {hora(registro.registradoEm)}</time></li>)}</ol>
          {!registros.length && <p className="text-muted">Nenhuma batida nesta jornada.</p>}
          <small className="text-muted">Batidas após a meia-noite permanecem na data operacional da entrada.</small>
        </Card.Body></Card>
      </div>}
      <Modal show={confirmarSaida} onHide={() => setConfirmarSaida(false)} centered aria-labelledby="confirmar-saida">
        <Modal.Header closeButton><Modal.Title id="confirmar-saida">Encerrar jornada?</Modal.Title></Modal.Header>
        <Modal.Body>Confirme a saída. O horário será registrado pelo servidor.</Modal.Body>
        <Modal.Footer><Button variant="secondary" autoFocus onClick={() => setConfirmarSaida(false)}>Cancelar</Button><Button variant="danger" disabled={registrando || loading || !online || !status?.tiposDisponiveis.includes('SAIDA')} onClick={() => void registrarPonto('SAIDA')}>Confirmar saída</Button></Modal.Footer>
      </Modal>
    </Container>
  );
}
