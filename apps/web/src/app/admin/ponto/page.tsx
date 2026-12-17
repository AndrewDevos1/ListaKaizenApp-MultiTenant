'use client';

import { useSearchParams } from 'next/navigation';
import { resolveRestauranteId } from '@/lib/impersonation-context';
import DashboardPonto from './DashboardPonto';
import FolgasCompensatorias from '@/components/FolgasCompensatorias';
import { useAuth } from '@/contexts/AuthContext';
import { dataBR } from '@/lib/formatar';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Col, Form, Row, Spinner, Table } from 'react-bootstrap';
import { calcularPreviaJornada, formatarDuracao, minutosEntre } from '@/lib/previa-jornada';
import api from '@/lib/api';
import SaldoAcumulado from '@/components/SaldoAcumulado';
import VinculoPontoForm from './VinculoPontoForm';
import { consultarEspelhoRh as consultarEspelho, type EspelhoIndividual } from '@/lib/espelho-rh';
import { dataHoraSaoPaulo } from '@/lib/ponto-hora';
import { criarConsultaAtual } from '@/lib/consulta-atual';
import { amanhaSaoPaulo } from '@/lib/amanha-sao-paulo';

type Usuario = { id: number; nome: string; role: string; ativo?: boolean };
type Escala = {
  id: number;
  nome: string;
  usuario: { nome: string };
  vigenciaInicio: string;
  vigenciaFim: string | null;
};
type EspelhoResumo = { usuarioId: number; nome: string; pendente: boolean; minutosRealizados: number; minutosPrevistos: number | null; saldoOperacionalMinutos: number | null; diasPendentes: number };

type ModalidadeIntervalo = 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL';
type ModeloJornada = { ativo?: boolean; id: number; nome: string; versao: number; dias: { diaSemana: number; trabalha: boolean; entradaPrevista: string | null; saidaPrevista: string | null; modalidadeIntervalo?: ModalidadeIntervalo; intervaloInicio: string | null; intervaloFim: string | null; intervaloMinimoMinutos?: number | null; intervaloReferenciaMinutos?: number | null; intervaloMaximoMinutos?: number | null }[] };
type AtribuicaoModelo = { id: number; modeloId: number; modeloVersao: number; vigenciaInicio: string; vigenciaFim: string | null; usuario: { id: number; nome: string }; dias: ModeloJornada['dias'] };
type Lancamento = {
  id: number;
  tipo: string;
  minutosDelta: number;
  dataReferencia: string;
  motivo: string;
  usuario: { nome: string };
};
type JornadaExcecao = { id: number; usuarioId: number; data: string; trabalha: boolean; entradaPrevista: string | null; saidaPrevista: string | null; canceladaEm: string | null; usuario: { nome: string } };

const diasSemana = [
  { diaSemana: 1, nome: 'Seg' },
  { diaSemana: 2, nome: 'Ter' },
  { diaSemana: 3, nome: 'Qua' },
  { diaSemana: 4, nome: 'Qui' },
  { diaSemana: 5, nome: 'Sex' },
  { diaSemana: 6, nome: 'Sáb' },
  { diaSemana: 0, nome: 'Dom' },
];

function dataHojeLocal() {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const parte = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)?.value;
  return `${parte('year')}-${parte('month')}-${parte('day')}`;
}

const horas = (valor: number) =>
  `${valor < 0 ? '-' : ''}${String(Math.floor(Math.abs(valor) / 60)).padStart(2, '0')}:${String(Math.abs(valor) % 60).padStart(2, '0')}`;

export default function AdminPontoPage() {
  const { user } = useAuth();
  const selecionado = useSearchParams().get('restauranteId');
  const global = user?.role === 'SUPER_ADMIN';
  const id = global
    ? resolveRestauranteId(selecionado, typeof window === 'undefined' ? null : sessionStorage.getItem('restauranteId'))
    : user?.restauranteId;
  if (!user) return <Spinner animation="border" />;
  if (!id) return <p>Selecione o restaurante para consultar a equipe.</p>;

  // A sincronização do turno não mexe nos formulários. Trocar de equipe limpa a página inteira.
  return <div key={[user.id, user.role, user.impersonationSessionId, id].join('-')}>
    <GestaoPonto gestorLocal={user.role === 'ADMIN'} restauranteId={id} />
  </div>;
}

function GestaoPonto({ gestorLocal, restauranteId }: { gestorLocal: boolean; restauranteId: number }) {
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [escalas, setEscalas] = useState<Escala[]>([]);
  const [modelos, setModelos] = useState<ModeloJornada[]>([]);
  const [atribuicoes, setAtribuicoes] = useState<AtribuicaoModelo[]>([]);
  const [modeloId, setModeloId] = useState('');
  const [versionarId, setVersionarId] = useState('');
  const [substituirVigente, setSubstituirVigente] = useState(false);
  const [selecionados, setSelecionados] = useState<number[]>([]);
  const [modalidadeIntervalo, setModalidadeIntervalo] = useState<ModalidadeIntervalo>('SEM_INTERVALO');
  const [intervaloInicio, setIntervaloInicio] = useState('');
  const [intervaloFim, setIntervaloFim] = useState('');
  const [intervaloMinimo, setIntervaloMinimo] = useState('');
  const [intervaloReferencia, setIntervaloReferencia] = useState('');
  const [intervaloMaximo, setIntervaloMaximo] = useState('');
  const [vigenciaFimModelo, setVigenciaFimModelo] = useState('');
  const [lancamentos, setLancamentos] = useState<Lancamento[]>([]);
  const [excecoes, setExcecoes] = useState<JornadaExcecao[]>([]);
  const [excecaoTrabalha, setExcecaoTrabalha] = useState(true);
  const [excecaoUsuarioId, setExcecaoUsuarioId] = useState('');
  const [excecaoData, setExcecaoData] = useState(dataHojeLocal);
  const [excecaoEntrada, setExcecaoEntrada] = useState('18:00');
  const [excecaoSaida, setExcecaoSaida] = useState('02:00');
  const chaveExcecao = useRef<{ payload: string; chave: string } | null>(null);
  const [competencia, setCompetencia] = useState(dataHojeLocal().slice(0, 7));
  const [resumo, setResumo] = useState<EspelhoResumo[]>([]);
  const [revisaoEspelho, setRevisaoEspelho] = useState(0);
  const [espelho, setEspelho] = useState<EspelhoIndividual | null>(null);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [usuarioId, setUsuarioId] = useState('');
  const abrirEspelho = (id: number, data: string) => {
    setCompetencia(data.slice(0, 7));
    setDataBatida(data);
    setUsuarioId(String(id));
  };
  const [nome, setNome] = useState('Jornada noturna');
  const [atribuicaoInicio, setAtribuicaoInicio] = useState(dataHojeLocal);
  const [atribuicaoProgramada, setAtribuicaoProgramada] = useState(false);
  const [bancoData, setBancoData] = useState(dataHojeLocal);
  const [legacyInicio, setLegacyInicio] = useState(amanhaSaoPaulo);
  const [entrada, setEntrada] = useState('18:00');
  const [saida, setSaida] = useState('02:00');
  const [dias, setDias] = useState<number[]>([1, 2, 3, 4, 5]);
  const [delta, setDelta] = useState('');
  const [motivo, setMotivo] = useState('');
  const [batidas, setBatidas] = useState<{ id: number; tipo: string; registradoEm: string; versao: number }[]>([]);
  const [tipoBatida, setTipoBatida] = useState('ENTRADA');
  const [horaBatida, setHoraBatida] = useState('08:00');
  const [dataBatida, setDataBatida] = useState(dataHojeLocal);
  const consultaAtual = useRef(criarConsultaAtual());
  const chaveAtribuicao = useRef<{ payload: string; chave: string } | null>(null);
  const duracao = minutosEntre(entrada, saida);
  const diaSeguinte = saida < entrada;
  const previa = calcularPreviaJornada({
    dias: dias.length, entrada, saida, modalidadeIntervalo,
    intervaloInicio, intervaloFim, intervaloMinimo, intervaloReferencia, intervaloMaximo,
  });
  const conflitoExcecao = excecoes.find((excecao) => !excecao.canceladaEm && excecao.usuarioId === Number(excecaoUsuarioId) && excecao.data.slice(0, 10) === excecaoData);
  const hoje = dataHojeLocal();
  const situacaoAtribuicao = (atribuicao: AtribuicaoModelo) => atribuicao.vigenciaFim && atribuicao.vigenciaFim.slice(0, 10) < hoje ? 'Encerrada' : atribuicao.vigenciaInicio.slice(0, 10) > hoje ? 'Programada' : 'Vigente';
  const modeloDaAtribuicao = (atribuicao: AtribuicaoModelo) => modelos.find((modelo) => modelo.id === atribuicao.modeloId);
  const resumoAtribuicoes = (usuario: Usuario) => atribuicoes.filter((atribuicao) => atribuicao.usuario.id === usuario.id && situacaoAtribuicao(atribuicao) !== 'Encerrada').map((atribuicao) => `${modeloDaAtribuicao(atribuicao)?.nome ?? 'Modelo indisponível'} v${atribuicao.modeloVersao} — ${situacaoAtribuicao(atribuicao)}`).join('; ') || 'Sem atribuição';
  const horariosAtribuicao = (atribuicao: AtribuicaoModelo) => {
    const diasTrabalho = atribuicao.dias.filter((dia) => dia.trabalha);
    return diasTrabalho.length ? [...new Set(diasTrabalho.map((dia) => `${dia.entradaPrevista}–${dia.saidaPrevista}`))].join(', ') : 'Não informado';
  };
  const intervaloAtribuicao = (atribuicao: AtribuicaoModelo) => {
    const descricoes = atribuicao.dias.filter((dia) => dia.trabalha).map((dia) => dia.modalidadeIntervalo === 'HORARIO_PLANEJADO'
      ? `${dia.intervaloInicio}–${dia.intervaloFim}`
      : dia.modalidadeIntervalo === 'DURACAO_FLEXIVEL'
        ? `${dia.intervaloMinimoMinutos}–${dia.intervaloMaximoMinutos} min (referência ${dia.intervaloReferenciaMinutos} min)`
        : 'Sem intervalo previsto');
    return descricoes.length ? [...new Set(descricoes)].join(', ') : 'Não informado';
  };

  const carregar = useCallback(async () => {
    try {
      setCarregando(true);
      const [u, a, b, m, atribuicoesAtuais, excecoesAtuais] = await Promise.all([
        api.get<Usuario[]>('/v1/admin/usuarios'), api.get<Escala[]>('/v1/admin/escalas-trabalho'), api.get<Lancamento[]>('/v1/admin/banco-horas/lancamentos'), api.get<ModeloJornada[]>('/v1/admin/modelos-jornada'), api.get<AtribuicaoModelo[]>('/v1/admin/modelos-jornada/atribuicoes'), api.get<JornadaExcecao[]>('/v1/admin/jornada-excecoes'),
      ]);
      setUsuarios(u.data.filter((usuario) => usuario.role === 'COLLABORATOR' && usuario.ativo !== false)); setEscalas(a.data); setLancamentos(b.data); setModelos(m.data); setAtribuicoes(atribuicoesAtuais.data); setExcecoes(excecoesAtuais.data);
    } catch {
      setErro('Não foi possível carregar funcionários, escalas e banco de horas.');
    } finally {
      setCarregando(false);
    }
  }, []);

  const consultarEspelhoRh = useCallback(async (id?: number) => {
    const consulta = consultaAtual.current.iniciar();
    setErro('');
    try {
      const resultado = await consultarEspelho(api.get, competencia, id);
      if (!consultaAtual.current.atual(consulta)) return;
      if (resultado.erro) { setErro(resultado.erro); return; }
      const novasBatidas = id
        ? (await api.get<{ id: number; tipo: string; registradoEm: string; versao: number }[]>('/v1/admin/ponto/batidas', { params: { usuarioId: id, data: dataBatida } })).data
        : [];
      if (!consultaAtual.current.atual(consulta)) return;
      setEspelho(resultado.espelho ?? null);
      setResumo(resultado.resumo);
      setBatidas(novasBatidas);
    } catch {
      if (consultaAtual.current.atual(consulta)) setErro('Não foi possível consultar as batidas do período.');
    }
  }, [competencia, dataBatida]);

  useEffect(() => {
    setEspelho(null);
    setBatidas([]);
    if (!usuarioId) consultaAtual.current.iniciar();
  }, [usuarioId, revisaoEspelho]);

  useEffect(() => { setResumo([]); }, [competencia, revisaoEspelho]);

  useEffect(() => {
    if (usuarioId) void consultarEspelhoRh(Number(usuarioId));
  }, [usuarioId, consultarEspelhoRh, revisaoEspelho]);

  const corrigirBatida = async (id: number, versao: number, remover = false) => {
    if (!motivo.trim()) { setErro('Informe o motivo da correção.'); return; }
    setErro('');
    try {
      const base = { versao, motivo: motivo.trim() };
      if (remover) await api.delete(`/v1/admin/ponto/batidas/${id}`, { data: base });
      else await api.patch(`/v1/admin/ponto/batidas/${id}`, { ...base, registradoEm: dataHoraSaoPaulo(dataBatida, horaBatida) });
      setOk('Batida corrigida com trilha auditável.');
      await consultarEspelhoRh(Number(usuarioId));
    } catch (erroCorrecao: unknown) {
      const resposta = erroCorrecao as { response?: { status?: number }, message?: string };
      setErro(resposta.response?.status === 409 ? 'Batida alterada por outra pessoa; consulte novamente.' : resposta.message || 'Correção recusada.');
    }
  };

  const inserirBatida = async () => {
    if (!motivo.trim() || !usuarioId) { setErro('Selecione o colaborador e informe o motivo da inserção.'); return; }
    setErro('');
    try {
      await api.post('/v1/admin/ponto/batidas', { usuarioId: Number(usuarioId), tipo: tipoBatida, registradoEm: dataHoraSaoPaulo(dataBatida, horaBatida), motivo: motivo.trim() });
      setOk('Batida inserida com trilha auditável.');
      await consultarEspelhoRh(Number(usuarioId));
    } catch { setErro('Inserção recusada.'); }
  };

  useEffect(() => { void carregar(); }, [carregar]);
  useEffect(() => {
    setSubstituirVigente(false);
    setVigenciaFimModelo('');
    setAtribuicaoInicio(atribuicaoProgramada ? amanhaSaoPaulo() : dataHojeLocal());
  }, [atribuicaoProgramada]);

  const alternarDia = (diaSemana: number, marcado: boolean) => {
    setDias((anteriores) => marcado
      ? [...anteriores.filter((dia) => dia !== diaSemana), diaSemana]
      : anteriores.filter((dia) => dia !== diaSemana));
  };

  const enviarAjuste = async (evento: FormEvent) => {
    evento.preventDefault();
    if (salvando) return;
    setErro('');
    setOk('');
    const id = Number(usuarioId);
    if (!usuarios.some((usuario) => usuario.id === id)) {
      setErro('Selecione um colaborador do restaurante.');
      return;
    }
    setSalvando(true);
    try {
      await api.post('/v1/admin/banco-horas/lancamentos', {
        usuarioId: id, tipo: 'AJUSTE_MANUAL',
        minutosDelta: Number(delta), dataReferencia: bancoData, motivo,
      });
      setOk('Ajuste auditado criado.');
      await carregar();
      setRevisaoEspelho(v => v + 1);
    } catch (erroEnvio: unknown) {
      const resposta = erroEnvio as { response?: { data?: { message?: string } } };
      setErro(resposta.response?.data?.message || 'Operação recusada.');
    } finally {
      setSalvando(false);
    }
  };

  const salvarModelo = async (evento: FormEvent) => {
    evento.preventDefault();
    if (!dias.length || !duracao) { setErro('Defina dias e horários válidos para o modelo.'); return; }
    if (modalidadeIntervalo === 'HORARIO_PLANEJADO' && (!hora(intervaloInicio) || !hora(intervaloFim) || intervaloInicio === intervaloFim)) { setErro('Informe início e fim válidos para o intervalo planejado.'); return; }
    const [minimo, referencia, maximo] = [intervaloMinimo, intervaloReferencia, intervaloMaximo].map(Number);
    if (modalidadeIntervalo === 'DURACAO_FLEXIVEL' && (!Number.isInteger(minimo) || !Number.isInteger(referencia) || !Number.isInteger(maximo) || minimo < 1 || minimo > referencia || referencia > maximo)) { setErro('Informe durações com mínimo ≤ referência ≤ máximo.'); return; }
    const intervalo = modalidadeIntervalo === 'HORARIO_PLANEJADO' ? { intervaloInicio, intervaloFim } : modalidadeIntervalo === 'DURACAO_FLEXIVEL' ? { intervaloMinimoMinutos: minimo, intervaloReferenciaMinutos: referencia, intervaloMaximoMinutos: maximo } : {};
    setSalvando(true); setErro('');
    try { const modelo = await api.post<ModeloJornada>(versionarId ? `/v1/admin/modelos-jornada/${versionarId}/versoes` : '/v1/admin/modelos-jornada', { nome, dias: diasSemana.map(d => dias.includes(d.diaSemana) ? { diaSemana: d.diaSemana, trabalha: true, entradaPrevista: entrada, saidaPrevista: saida, modalidadeIntervalo, ...intervalo } : { diaSemana: d.diaSemana, trabalha: false, modalidadeIntervalo: 'SEM_INTERVALO' }) }); setModelos(x => [...x.map(m => m.id === Number(versionarId) ? { ...m, ativo: false } : m), modelo.data]); setModeloId(String(modelo.data.id)); setOk(versionarId ? 'Nova versão criada; atribuições anteriores preservadas.' : 'Modelo de jornada criado.'); setVersionarId(''); } catch { setErro('Não foi possível criar o modelo.'); } finally { setSalvando(false); }
  };
  const atribuirModelo = async (evento: FormEvent) => {
    evento.preventDefault(); if (!modeloId || !selecionados.length) { setErro('Selecione modelo e colaboradores.'); return; }
    if (atribuicaoProgramada && atribuicaoInicio <= dataHojeLocal()) { setErro('A data da atribuição programada deve ser posterior a hoje.'); return; }
    const payload = JSON.stringify({ modeloId: Number(modeloId), usuarioIds: [...selecionados].sort((a, b) => a - b), vigenciaInicio: atribuicaoProgramada ? atribuicaoInicio : dataHojeLocal(), vigenciaFim: vigenciaFimModelo || null, ...(!atribuicaoProgramada || substituirVigente ? { substituirVigente: true } : {}) });
    if (chaveAtribuicao.current?.payload !== payload) chaveAtribuicao.current = { payload, chave: crypto.randomUUID() };
    setSalvando(true); setErro(''); try { await api.post('/v1/admin/modelos-jornada/atribuicoes', { ...JSON.parse(payload), vigenciaFim: vigenciaFimModelo || undefined, chaveIdempotencia: chaveAtribuicao.current.chave }); chaveAtribuicao.current = null; await carregar(); setOk('Modelo atribuído ao lote selecionado.'); } catch (e: any) { setErro(e?.response?.data?.message || 'Atribuição recusada.'); } finally { setSalvando(false); }
  };
  const salvarExcecao = async (evento: FormEvent) => {
    evento.preventDefault();
    const id = Number(excecaoUsuarioId);
    if (!usuarios.some((usuario) => usuario.id === id)) { setErro('Selecione um colaborador do restaurante.'); return; }
    if (conflitoExcecao) { setErro('Já existe exceção ativa para este colaborador e data.'); return; }
    if (excecaoTrabalha && (!hora(excecaoEntrada) || !hora(excecaoSaida) || excecaoEntrada === excecaoSaida)) { setErro('Informe horários válidos e diferentes para a exceção.'); return; }
    const payload = JSON.stringify({ usuarioId: id, data: excecaoData, trabalha: excecaoTrabalha, entradaPrevista: excecaoTrabalha ? excecaoEntrada : undefined, saidaPrevista: excecaoTrabalha ? excecaoSaida : undefined });
    if (chaveExcecao.current?.payload !== payload) chaveExcecao.current = { payload, chave: crypto.randomUUID() };
    setSalvando(true); setErro('');
    try { await api.post('/v1/admin/jornada-excecoes', { ...JSON.parse(payload), chaveIdempotencia: chaveExcecao.current.chave }); chaveExcecao.current = null; setOk('Exceção de jornada registrada.'); await carregar(); }
    catch (e: any) { setErro(e?.response?.data?.message || 'Exceção recusada.'); }
    finally { setSalvando(false); }
  };
  const cancelarExcecao = async (id: number) => {
    setSalvando(true); setErro('');
    try { await api.delete(`/v1/admin/jornada-excecoes/${id}`); setOk('Exceção cancelada; a jornada aplicável voltará a valer.'); await carregar(); }
    catch (e: any) { setErro(e?.response?.data?.message || 'Cancelamento recusado.'); }
    finally { setSalvando(false); }
  };
  const cancelarEscala = async (id: number) => {
    setSalvando(true); setErro('');
    try { await api.delete(`/v1/admin/escalas-trabalho/${id}`); setOk('Escala futura cancelada; a escala anterior voltará a valer.'); await carregar(); }
    catch (e: any) { setErro(e?.response?.data?.message || 'Cancelamento recusado.'); }
    finally { setSalvando(false); }
  };
  const hora = (valor: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(valor);

  const seletorColaborador = (id: string) => (
    <Form.Group className="mb-3" controlId={id}>
      <Form.Label>Colaborador</Form.Label>
      <Form.Select value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)} required>
        <option value="">Selecione pelo nome</option>
        {usuarios.map((usuario) => <option key={usuario.id} value={usuario.id}>{usuario.nome}</option>)}
      </Form.Select>
    </Form.Group>
  );

  return (
    <>
      <DashboardPonto restauranteId={restauranteId} gestor={gestorLocal} onAtalho={abrirEspelho}
        podeCorrigir={id => usuarios.some(usuario => usuario.id === id && usuario.role === 'COLLABORATOR')} />
      {carregando ? <Spinner animation="border" /> : <>
      <h2 className="h4">Ponto e banco de horas</h2>
      <p>Selecione um colaborador no Espelho para informar a admissão. Em Jornadas e atribuições, defina os horários e os dias de trabalho.</p>
      {erro && <Alert variant="danger">{erro}</Alert>}
      {ok && <Alert variant="success">{ok}</Alert>}
      {gestorLocal && <FolgasCompensatorias gestor aoDecidir={() => {
        setRevisaoEspelho(v => v + 1);
        void api.get<Lancamento[]>('/v1/admin/banco-horas/lancamentos')
          .then(({ data }) => setLancamentos(data))
          .catch(() => setErro('Atualize a página para conferir os lançamentos.'));
      }} />}
      <Card id="espelho" className="mb-3">
        <Card.Body>
          <Card.Title>Espelho RH por período</Card.Title>
          <Row className="align-items-end g-2">
            <Col md={3}><Form.Group controlId="espelho-colaborador"><Form.Label>Colaborador</Form.Label><Form.Select value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)}><option value="">Somente resumo do time</option>{usuarios.map((usuario) => <option key={usuario.id} value={usuario.id}>{usuario.nome}</option>)}</Form.Select></Form.Group></Col>
            <Col md={3}><Form.Group controlId="espelho-competencia"><Form.Label>Competência</Form.Label><Form.Control type="month" value={competencia} onChange={(e) => setCompetencia(e.target.value)} /></Form.Group></Col>
            <Col md={3}><Button onClick={() => void consultarEspelhoRh(Number(usuarioId) || undefined)}>Consultar período</Button></Col>
          </Row>
          {espelho?.usuarioId === Number(usuarioId) && espelho.vinculo !== undefined && (
            <VinculoPontoForm key={espelho.usuarioId + '-' + (espelho.vinculo?.versao ?? 0)}
              usuarioId={espelho.usuarioId} vinculo={espelho.vinculo}
              aoSalvar={() => {
                setOk('Vínculo salvo. As batidas foram preservadas.');
                setRevisaoEspelho(v => v + 1);
              }} />
          )}
          {espelho?.usuarioId === Number(usuarioId) && espelho.competencia === competencia && (
            <SaldoAcumulado dados={espelho.acumulado} gestor />
          )}
          {espelho && espelho.usuarioId === Number(usuarioId) && (!espelho.competencia || espelho.competencia === competencia) && (
            <Alert className="mt-3 mb-0" variant="info">
              Espelho individual: realizado {horas(espelho.totais.minutosRealizados)}, previsto {espelho.totais.minutosPrevistos === null ? 'Sem referência' : horas(espelho.totais.minutosPrevistos)},
              {' '}saldo {espelho.totais.diasPendentes > 0 ? 'Pendente' : espelho.totais.saldoOperacionalMinutos === null ? 'Não apurável' : horas(espelho.totais.saldoOperacionalMinutos)}, pendências {espelho.totais.diasPendentes}.
              {' '}Fonte: {espelho.dias?.find((dia) => dia.fonteJornada?.tipo === 'MODELO')?.fonteJornada ? `modelo v${espelho.dias.find((dia) => dia.fonteJornada?.tipo === 'MODELO')?.fonteJornada?.versao}` : 'legado'}.
              {espelho.dias?.some(dia => dia.pendente) && (
                <div>Confira as batidas incompletas de {espelho.dias.filter(dia => dia.pendente).map(dia => dataBR(dia.data)).join(', ')}.</div>
              )}
            </Alert>
          )}
          <Table responsive className="mt-3"><thead><tr><th>Colaborador</th><th>Realizado</th><th>Previsto</th><th>Saldo</th><th>Pendências</th><th /></tr></thead><tbody>{resumo.map((item) => <tr key={item.usuarioId}><td>{item.nome}</td><td>{horas(item.minutosRealizados)}</td><td>{item.minutosPrevistos === null ? 'Sem referência' : horas(item.minutosPrevistos)}</td><td>{item.diasPendentes > 0 ? 'Pendente' : item.saldoOperacionalMinutos === null ? 'Não apurável' : horas(item.saldoOperacionalMinutos)}</td><td>{item.pendente ? item.diasPendentes : '—'}</td><td><Button size="sm" variant="outline-primary" onClick={() => { setUsuarioId(String(item.usuarioId)); void consultarEspelhoRh(item.usuarioId); }}>Ver espelho</Button></td></tr>)}</tbody></Table>
          {usuarioId && <><Row className="g-2 align-items-end"><Col md={2}><Form.Group controlId="inserir-tipo"><Form.Label>Tipo</Form.Label><Form.Select value={tipoBatida} onChange={(e) => setTipoBatida(e.target.value)}><option>ENTRADA</option><option>PAUSA</option><option>RETORNO</option><option>SAIDA</option></Form.Select></Form.Group></Col><Col md={3}><Form.Group controlId="correcao-data"><Form.Label>Data</Form.Label><Form.Control type="date" value={dataBatida} onChange={(e) => setDataBatida(e.target.value)} /></Form.Group></Col><Col md={2}><Form.Group controlId="correcao-hora"><Form.Label>Hora</Form.Label><Form.Control type="time" value={horaBatida} onChange={(e) => setHoraBatida(e.target.value)} /></Form.Group></Col><Col md={3}><Form.Group controlId="correcao-motivo"><Form.Label>Motivo auditável</Form.Label><Form.Control value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={255} /></Form.Group></Col><Col md={2}><Button onClick={() => void inserirBatida()}>Inserir batida</Button></Col></Row><Table responsive className="mt-2 mb-0"><thead><tr><th>Batida</th><th>Horário</th><th>Versão</th><th /></tr></thead><tbody>{batidas.map((batida) => <tr key={batida.id}><td>{batida.tipo}</td><td>{new Date(batida.registradoEm).toLocaleString('pt-BR')}</td><td>{batida.versao}</td><td><Button size="sm" onClick={() => void corrigirBatida(batida.id, batida.versao)}>Corrigir</Button>{' '}<Button size="sm" variant="outline-danger" onClick={() => void corrigirBatida(batida.id, batida.versao, true)}>Remover</Button></td></tr>)}</tbody></Table></>}
          <small className="text-muted">Correções registram autor, data, motivo, antes e depois.</small>
        </Card.Body>
      </Card>
      <Card id="jornadas" className="mb-3"><Card.Body><Card.Title>Jornadas e atribuições</Card.Title><Form onSubmit={(e) => void salvarModelo(e)}><Form.Label htmlFor="versionar-modelo">Criar modelo ou nova versão (use os dias e horários abaixo)</Form.Label><Form.Select id="versionar-modelo" aria-label="Versionar modelo" value={versionarId} onChange={e => setVersionarId(e.target.value)}><option value="">Novo modelo</option>{modelos.filter(m => m.ativo !== false).map(m => <option key={m.id} value={m.id}>{m.nome} v{m.versao}</option>)}</Form.Select><Row className="g-2"><Col md={4}><Form.Label>Nome</Form.Label><Form.Control aria-label="Nome do modelo" value={nome} onChange={e => setNome(e.target.value)} /></Col><Col md={2}><Form.Label htmlFor="modelo-entrada">Entrada</Form.Label><Form.Control id="modelo-entrada" type="time" value={entrada} onChange={e => setEntrada(e.target.value)} /></Col><Col md={2}><Form.Label htmlFor="modelo-saida">Saída</Form.Label><Form.Control id="modelo-saida" type="time" value={saida} onChange={e => setSaida(e.target.value)} /></Col><Col md={3}><Form.Label htmlFor="modelo-modalidade-intervalo">Modalidade do intervalo</Form.Label><Form.Select id="modelo-modalidade-intervalo" value={modalidadeIntervalo} onChange={e => setModalidadeIntervalo(e.target.value as ModalidadeIntervalo)}><option value="SEM_INTERVALO">Sem intervalo previsto</option><option value="HORARIO_PLANEJADO">Horário planejado</option><option value="DURACAO_FLEXIVEL">Duração flexível</option></Form.Select></Col>{modalidadeIntervalo === 'HORARIO_PLANEJADO' && <><Col md={2}><Form.Label htmlFor="modelo-intervalo-inicio">Intervalo início</Form.Label><Form.Control id="modelo-intervalo-inicio" type="time" value={intervaloInicio} onChange={e => setIntervaloInicio(e.target.value)} /></Col><Col md={2}><Form.Label htmlFor="modelo-intervalo-fim">Intervalo fim</Form.Label><Form.Control id="modelo-intervalo-fim" type="time" value={intervaloFim} onChange={e => setIntervaloFim(e.target.value)} /></Col></>}{modalidadeIntervalo === 'DURACAO_FLEXIVEL' && <><Col md={2}><Form.Label htmlFor="modelo-intervalo-minimo">Mínimo (min)</Form.Label><Form.Control id="modelo-intervalo-minimo" type="number" min="1" value={intervaloMinimo} onChange={e => setIntervaloMinimo(e.target.value)} /></Col><Col md={2}><Form.Label htmlFor="modelo-intervalo-referencia">Referência (min)</Form.Label><Form.Control id="modelo-intervalo-referencia" type="number" min="1" value={intervaloReferencia} onChange={e => setIntervaloReferencia(e.target.value)} /></Col><Col md={2}><Form.Label htmlFor="modelo-intervalo-maximo">Máximo (min)</Form.Label><Form.Control id="modelo-intervalo-maximo" type="number" min="1" value={intervaloMaximo} onChange={e => setIntervaloMaximo(e.target.value)} /></Col></>}</Row><fieldset className="mt-2"><legend className="fs-6 mb-1">Dias</legend>{diasSemana.map(d => <Form.Check inline id={"modelo-dia-" + d.diaSemana} key={`modelo-${d.diaSemana}`} label={d.nome} checked={dias.includes(d.diaSemana)} onChange={e => alternarDia(d.diaSemana, e.target.checked)} />)}</fieldset>
          <div role="status" aria-live="polite" aria-atomic="true" id="previa-jornada"
            className="my-2 rounded p-3 text-wrap"
            style={{ background: 'var(--status-info-subtle-bg)', color: 'var(--status-info-text)', borderLeft: '4px solid var(--link-color)' }}>
            {'motivo' in previa ? previa.motivo : <>
              <strong className="d-block fs-5">
                {previa.estimativa && 'Estimativa semanal de '}{formatarDuracao(previa.semanal)}{!previa.estimativa && ' por semana'}
              </strong>
              {dias.length} {dias.length === 1 ? 'dia' : 'dias'} × {formatarDuracao(previa.diaria)} por dia
              {diaSeguinte && ' · Saída no dia seguinte'}
              {previa.pausa === 0 ? ' · Sem intervalo previsto' : <>
                <div>Turno bruto de {formatarDuracao(previa.bruta)} · {previa.estimativa
                  ? <>Intervalo flexível de {intervaloMinimo} a {intervaloMaximo} min (referência de {previa.pausa} min)</>
                  : <>Intervalo das {intervaloInicio} às {intervaloFim} ({previa.pausa} min)</>}</div>
              </>}
            </>}
          </div>
          <Button type="submit" disabled={salvando}>{versionarId ? 'Criar nova versão' : 'Criar jornada'}</Button></Form><hr/><Form onSubmit={(e) => void atribuirModelo(e)}><Row className="g-2"><Col md={4}><Form.Label>Modelo</Form.Label><Form.Select aria-label="Modelo de jornada" value={modeloId} onChange={e => setModeloId(e.target.value)}><option value="">Selecione</option>{modelos.filter(m => m.ativo !== false).map(m => <option key={m.id} value={m.id}>{m.nome} v{m.versao}</option>)}</Form.Select></Col><Col md={4}><Form.Label>Quando começa?</Form.Label><div><Form.Check inline type="radio" name="tipo-atribuicao" id="atribuicao-imediata" label="Imediata" checked={!atribuicaoProgramada} onChange={() => { setAtribuicaoProgramada(false); setAtribuicaoInicio(dataHojeLocal()); }} /><Form.Check inline type="radio" name="tipo-atribuicao" id="atribuicao-programada" label="Programada" checked={atribuicaoProgramada} onChange={() => setAtribuicaoProgramada(true)} /></div></Col>{atribuicaoProgramada && <Col md={3}><Form.Label>Data de início</Form.Label><Form.Control id="atribuicao-inicio" type="date" min={amanhaSaoPaulo()} value={atribuicaoInicio} onChange={e => setAtribuicaoInicio(e.target.value)} /></Col>}<Col md={3}><Form.Label>Fim vigência</Form.Label><Form.Control type="date" value={vigenciaFimModelo} onChange={e => setVigenciaFimModelo(e.target.value)} /></Col></Row><Form.Label className="mt-2">Colaboradores</Form.Label>{usuarios.map(u => <Form.Check id={`modelo-user-${u.id}`} key={`modelo-user-${u.id}`} label={`${u.nome} — ${resumoAtribuicoes(u)}`} checked={selecionados.includes(u.id)} onChange={e => setSelecionados(s => e.target.checked ? [...s, u.id] : s.filter(id => id !== u.id))} />)}<Alert className="mt-2 mb-2" variant="info">{atribuicaoProgramada ? <>A atribuição começará em {atribuicaoInicio}. Conflitos existentes exigem confirmação abaixo.</> : <>A jornada vigente será substituída hoje. Batidas e histórico permanecem preservados.</>}</Alert>{atribuicaoProgramada && <Form.Check id="substituir-vigente" label="Confirmo a substituição da jornada vigente na data escolhida (encerra a anterior na véspera; preserva histórico)" checked={substituirVigente} onChange={e => setSubstituirVigente(e.target.checked)} />}<Button className="mt-2" type="submit" disabled={salvando || !modeloId || !selecionados.length}>Atribuir aos selecionados</Button></Form>{atribuicoes.length > 0 && <Table responsive className="mt-3 mb-0"><thead><tr><th>Colaborador</th><th>Modelo</th><th>Versão</th><th>Horários</th><th>Intervalo</th><th>Vigência</th><th>Status</th></tr></thead><tbody>{atribuicoes.map((atribuicao) => <tr key={atribuicao.id}><td>{atribuicao.usuario.nome}</td><td>{modeloDaAtribuicao(atribuicao)?.nome ?? 'Modelo indisponível'}</td><td>v{atribuicao.modeloVersao}</td><td>{horariosAtribuicao(atribuicao)}</td><td>{intervaloAtribuicao(atribuicao)}</td><td>{dataBR(atribuicao.vigenciaInicio)} — {atribuicao.vigenciaFim ? dataBR(atribuicao.vigenciaFim) : 'Aberta'}</td><td>{situacaoAtribuicao(atribuicao)}</td></tr>)}</tbody></Table>}</Card.Body></Card>
      <Card className="mb-3"><Card.Body><Card.Title>Exceções de jornada — histórico</Card.Title><Alert variant="info">Crie alterações por pessoa e data no <a href="/admin/calendario-equipe">Calendário da equipe</a>.</Alert><Table responsive className="mt-3 mb-0"><thead><tr><th>Colaborador</th><th>Data</th><th>Exceção</th><th>Status</th><th /></tr></thead><tbody>{excecoes.map((excecao) => <tr key={excecao.id}><td>{excecao.usuario.nome}</td><td>{dataBR(excecao.data)}</td><td>{excecao.trabalha ? `Trabalho ${excecao.entradaPrevista}–${excecao.saidaPrevista}` : 'Folga'}</td><td>{excecao.canceladaEm ? 'Cancelada' : 'Ativa'}</td><td>{!excecao.canceladaEm && <Button size="sm" variant="outline-danger" disabled={salvando} onClick={() => void cancelarExcecao(excecao.id)}>Cancelar</Button>}</td></tr>)}</tbody></Table></Card.Body></Card>
      <Row className="g-3">
        <Col lg={6} className="d-none">

          <Card>
            <Card.Body>
              <Card.Title>Criação legada desativada</Card.Title>
              <Form onSubmit={(evento) => evento.preventDefault()}>
                {seletorColaborador('escala-colaborador')}
                <Form.Group className="mb-3" controlId="escala-nome">
                  <Form.Label>Nome da escala</Form.Label>
                  <Form.Control value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} required />
                </Form.Group>
                <Form.Group className="mb-3" controlId="escala-vigencia">
                  <Form.Label>Início de vigência</Form.Label>
                  <Form.Control type="date" value={legacyInicio} onChange={(e) => setLegacyInicio(e.target.value)} required />
                </Form.Group>
                <Form.Group className="mb-3">
                  <Form.Label as="div">Dias de trabalho</Form.Label>
                  {diasSemana.map(({ diaSemana, nome: diaNome }) => (
                    <Form.Check
                      inline
                      key={diaSemana}
                      type="checkbox"
                      id={`escala-dia-${diaSemana}`}
                      label={diaNome}
                      checked={dias.includes(diaSemana)}
                      onChange={(e) => alternarDia(diaSemana, e.target.checked)}
                    />
                  ))}
                </Form.Group>
                <Row>
                  <Col sm={6}>
                    <Form.Group className="mb-3" controlId="escala-entrada">
                      <Form.Label>Entrada</Form.Label>
                      <Form.Control type="time" value={entrada} onChange={(e) => setEntrada(e.target.value)} required />
                    </Form.Group>
                  </Col>
                  <Col sm={6}>
                    <Form.Group className="mb-3" controlId="escala-saida">
                      <Form.Label>Saída</Form.Label>
                      <Form.Control type="time" value={saida} onChange={(e) => setSaida(e.target.value)} required />
                    </Form.Group>
                  </Col>
                </Row>
                <Alert variant="info">
                  Jornada prevista: <strong>{duracao ? horas(duracao) : 'horários inválidos'}</strong>
                  {diaSeguinte && <span> — saída no dia seguinte (+1 dia)</span>}.
                  A pausa é opcional e só é descontada quando registrada no ponto.
                  O dia de referência é o da entrada.
                </Alert>
                <Button type="submit" disabled={salvando || dias.length === 0 || duracao === 0}>
                  {salvando ? 'Salvando...' : 'Criar escala'}
                </Button>
              </Form>
            </Card.Body>
          </Card>
        </Col>
        <Col id="banco" lg={6}>
          <Card>
            <Card.Body>
              <Card.Title>Ajuste administrativo</Card.Title>
              <Form onSubmit={(evento) => void enviarAjuste(evento)}>
                {seletorColaborador('ajuste-colaborador')}
                <Form.Group className="mb-3" controlId="ajuste-minutos">
                  <Form.Label>Minutos (+ crédito, - débito)</Form.Label>
                  <Form.Control type="number" value={delta} onChange={(e) => setDelta(e.target.value)} required />
                </Form.Group>
                <Form.Group className="mb-3" controlId="ajuste-data">
                  <Form.Label>Data de referência</Form.Label>
                  <Form.Control type="date" value={bancoData} onChange={(e) => setBancoData(e.target.value)} required />
                </Form.Group>
                <Form.Group className="mb-3" controlId="ajuste-motivo">
                  <Form.Label>Motivo auditável</Form.Label>
                  <Form.Control value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
                </Form.Group>
                <Button type="submit" disabled={salvando}>{salvando ? 'Salvando...' : 'Registrar ajuste'}</Button>
              </Form>
            </Card.Body>
          </Card>
        </Col>
      </Row>
      <Card className="mt-3">
        <Card.Header>Histórico de escalas legadas</Card.Header>
        <Table responsive>
          <thead><tr><th>Colaborador</th><th>Escala</th><th>Início</th><th>Fim</th><th /></tr></thead>
          <tbody>
            {escalas.map((escala) => (
              <tr key={escala.id}>
                <td>{escala.usuario.nome}</td><td>{escala.nome}</td>
                <td>{dataBR(escala.vigenciaInicio)}</td>
                <td>{escala.vigenciaFim ? dataBR(escala.vigenciaFim) : "Aberta"}</td>
                <td>{escala.vigenciaInicio > dataHojeLocal() && <Button size="sm" variant="outline-danger" disabled={salvando} onClick={() => void cancelarEscala(escala.id)}>Cancelar futura</Button>}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      <Card className="mt-3">
        <Card.Header>Lançamentos auditados</Card.Header>
        <Table responsive>
          <thead><tr><th>Colaborador</th><th>Tipo</th><th>Data</th><th>Delta</th><th>Motivo</th></tr></thead>
          <tbody>
            {lancamentos.map((lancamento) => (
              <tr key={lancamento.id}>
                <td>{lancamento.usuario.nome}</td><td>{lancamento.tipo}</td>
                <td>{dataBR(lancamento.dataReferencia)}</td>
                <td>{horas(lancamento.minutosDelta)}</td><td>{lancamento.motivo}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      </>}
    </>
  );
}
