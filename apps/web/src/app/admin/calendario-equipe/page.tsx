'use client';

import api, { getApiErrorMessage } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Col, Form, Row, Spinner, Table } from 'react-bootstrap';

type Area = { id: number; nome: string };
type Restaurante = { id: number; nome: string };
type JornadaEfetiva = { trabalha: boolean; entradaPrevista: string | null; saidaPrevista: string | null; modalidadeIntervalo: ModalidadeIntervalo | null; intervaloInicio: string | null; intervaloFim: string | null; intervaloMinimoMinutos: number | null; intervaloReferenciaMinutos: number | null; intervaloMaximoMinutos: number | null };
type Dia = { foraDoVinculo?: boolean; jornadaEfetiva: JornadaEfetiva | null; data: string; minutosPrevistos: number | null; minutosRealizados: number; pendente: boolean; excecao: boolean; overnight: boolean; vigencia: { inicio: string; fim: string | null } | null; fonteJornada: { tipo: string; modeloId?: number; versao?: number } | null; classificacao: { tipo: string } | null; batidas: { tipo: string }[]; conflitos: { ativo: boolean; motivos: string[] }; saldoOperacionalMinutos: number | null };
type Colaborador = { usuarioId: number; nome: string; areas: Area[]; dias: Dia[] };
type ModalidadeIntervalo = 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL';
const horas = (minutos: number) => `${String(Math.floor(Math.abs(minutos) / 60)).padStart(2, '0')}:${String(Math.abs(minutos) % 60).padStart(2, '0')}`;
const competenciaAtual = () => { const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(new Date()); const parte = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((item) => item.type === tipo)?.value; return `${parte('year')}-${parte('month')}`; };
const restauranteAtivo = () => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('restauranteId') ?? sessionStorage.getItem('restauranteId') ?? '';

export default function CalendarioEquipePage() {
  const { isSuperAdmin } = useAuth();
  const [competencia, setCompetencia] = useState(competenciaAtual);
  const [restauranteId, setRestauranteId] = useState(restauranteAtivo);
  const [restaurantes, setRestaurantes] = useState<Restaurante[]>([]);
  const [areaId, setAreaId] = useState('');
  const [usuarioId, setUsuarioId] = useState('');
  const [areas, setAreas] = useState<Area[]>([]);
  const [colaboradores, setColaboradores] = useState<Colaborador[]>([]);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [edicao, setEdicao] = useState<{ usuarioId: number; nome: string; data: string } | null>(null);
  const [tipo, setTipo] = useState<'TRABALHO' | 'FOLGA'>('TRABALHO');
  const [entrada, setEntrada] = useState('08:00'), [saida, setSaida] = useState('17:00');
  const [modalidadeIntervalo, setModalidadeIntervalo] = useState<ModalidadeIntervalo>('SEM_INTERVALO');
  const [intervaloInicio, setIntervaloInicio] = useState('12:00'), [intervaloFim, setIntervaloFim] = useState('13:00');
  const [intervaloMinimo, setIntervaloMinimo] = useState('30'), [intervaloReferencia, setIntervaloReferencia] = useState('60'), [intervaloMaximo, setIntervaloMaximo] = useState('90');
  const [salvando, setSalvando] = useState(false), [recarregar, setRecarregar] = useState(0);
  const cancelamento = useRef(0);
  const chave = useRef<{ payload: string; valor: string } | null>(null);
  useEffect(() => {
    if (!isSuperAdmin) return;
    const url = new URL(window.location.href);
    if ((url.searchParams.get('restauranteId') ?? '') === restauranteId) return;
    if (restauranteId) url.searchParams.set('restauranteId', restauranteId);
    else url.searchParams.delete('restauranteId');
    window.history.replaceState(null, '', url);
  }, [isSuperAdmin, restauranteId]);
  useEffect(() => { if (!isSuperAdmin) return; void api.get<Restaurante[]>('/restaurantes').then(({ data }) => setRestaurantes(data)).catch(() => setErro('Não foi possível carregar os restaurantes.')); }, [isSuperAdmin]);
  useEffect(() => {
    setAreas([]);
    if (isSuperAdmin && !restauranteId) return;
    let ativo = true;
    void (async () => {
      try {
        const { data } = await api.get<Area[]>('/v1/areas', { params: isSuperAdmin ? { restauranteId } : {} });
        if (ativo) setAreas(data);
      } catch {
        if (ativo) setErro('Não foi possível carregar as áreas.');
      }
    })();
    return () => { ativo = false; };
  }, [isSuperAdmin, restauranteId]);
  useEffect(() => { if (isSuperAdmin && !restauranteId) { setColaboradores([]); setCarregando(false); return; } let ativo = true; void (async () => { setCarregando(true); setColaboradores([]); setErro(''); try { const { data } = await api.get<{ colaboradores: Colaborador[] }>('/v1/admin/espelho-ponto/calendario', { params: { competencia, ...(isSuperAdmin ? { restauranteId } : {}), ...(areaId ? { areaId } : {}), ...(usuarioId ? { usuarioId } : {}) } }); if (ativo) setColaboradores(data.colaboradores); } catch (error) { if (ativo) setErro(getApiErrorMessage(error, 'Não foi possível carregar o calendário.')); } finally { if (ativo) setCarregando(false); } })(); return () => { ativo = false; }; }, [competencia, isSuperAdmin, restauranteId, areaId, usuarioId, recarregar]);
  useEffect(() => { setEdicao(null); chave.current = null; setErro(''); setSalvando(false); return () => { cancelamento.current++; }; }, [competencia, restauranteId, isSuperAdmin, areaId, usuarioId]);
  const abrirEdicao = (colaborador: Colaborador, dia: Dia) => {
    const jornada = dia.jornadaEfetiva;
    chave.current = null; setErro('');
    setEdicao({ usuarioId: colaborador.usuarioId, nome: colaborador.nome, data: dia.data });
    setTipo(jornada?.trabalha === false ? 'FOLGA' : 'TRABALHO');
    setEntrada(jornada?.entradaPrevista ?? ''); setSaida(jornada?.saidaPrevista ?? '');
    setModalidadeIntervalo(jornada?.modalidadeIntervalo ?? (jornada?.intervaloInicio && jornada.intervaloFim ? 'HORARIO_PLANEJADO' : 'SEM_INTERVALO'));
    setIntervaloInicio(jornada?.intervaloInicio ?? ''); setIntervaloFim(jornada?.intervaloFim ?? '');
    setIntervaloMinimo(String(jornada?.intervaloMinimoMinutos ?? '')); setIntervaloReferencia(String(jornada?.intervaloReferenciaMinutos ?? '')); setIntervaloMaximo(String(jornada?.intervaloMaximoMinutos ?? ''));
  };
  const salvar = async () => {
    if (!edicao || salvando) return;
    if (tipo === 'TRABALHO' && modalidadeIntervalo === 'HORARIO_PLANEJADO' && (!intervaloInicio || !intervaloFim || intervaloInicio === intervaloFim)) { setErro('Intervalo planejado inválido.'); return; }
    const minimo = Number(intervaloMinimo), referencia = Number(intervaloReferencia), maximo = Number(intervaloMaximo);
    if (tipo === 'TRABALHO' && modalidadeIntervalo === 'DURACAO_FLEXIVEL' && (!Number.isInteger(minimo) || !Number.isInteger(referencia) || !Number.isInteger(maximo) || minimo < 1 || minimo > referencia || referencia > maximo)) { setErro('Intervalo flexível inválido. Informe mínimo, referência e máximo em ordem crescente.'); return; }
    if (tipo === 'TRABALHO') {
      if (!entrada || !saida || entrada === saida) { setErro('Informe entrada e saída válidas.'); return; }
      const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
      const distancia = (inicio: string, fim: string) => (minutos(fim) - minutos(inicio) + 1440) % 1440;
      const duracao = distancia(entrada, saida);
      if ((modalidadeIntervalo === 'HORARIO_PLANEJADO' && (distancia(entrada, intervaloInicio) + distancia(intervaloInicio, intervaloFim) > duracao || distancia(intervaloInicio, intervaloFim) > duracao)) || (modalidadeIntervalo === 'DURACAO_FLEXIVEL' && maximo > duracao)) { setErro('Intervalo fora da jornada. Configure um intervalo compatível.'); return; }
    }
    const detalhesIntervalo = modalidadeIntervalo === 'HORARIO_PLANEJADO' ? { intervaloInicio, intervaloFim } : modalidadeIntervalo === 'DURACAO_FLEXIVEL' ? { intervaloMinimoMinutos: Number(intervaloMinimo), intervaloReferenciaMinutos: Number(intervaloReferencia), intervaloMaximoMinutos: Number(intervaloMaximo) } : {};
    const dados = { usuarioId: edicao.usuarioId, data: edicao.data, trabalha: tipo === 'TRABALHO', ...(tipo === 'TRABALHO' ? { entradaPrevista: entrada, saidaPrevista: saida, modalidadeIntervalo, ...detalhesIntervalo } : {}) };
    const payload = JSON.stringify(dados); if (chave.current?.payload !== payload) chave.current = { payload, valor: crypto.randomUUID() };
    const geracao = cancelamento.current;
    const vigente = () => geracao === cancelamento.current;
    setSalvando(true); setErro(''); try { await api.post('/v1/admin/jornada-excecoes', { ...dados, chaveIdempotencia: chave.current.valor }, { params: isSuperAdmin ? { restauranteId } : {} }); if (!vigente()) return; chave.current = null; setEdicao(null); setRecarregar(v => v + 1); } catch (error) { if (vigente()) setErro(getApiErrorMessage(error, 'Não foi possível alterar a jornada.')); } finally { if (vigente()) setSalvando(false); }
  };
  const cancelarExcecao = async (usuarioId: number, data: string) => {
    if (salvando) return;
    setSalvando(true); setErro('');
    const geracao = cancelamento.current;
    const vigente = () => geracao === cancelamento.current;
    const params = isSuperAdmin ? { restauranteId } : {};
    try {
      const { data: excecoes } = await api.get<{ id: number; usuarioId: number; data: string; canceladaEm: string | null }[]>('/v1/admin/jornada-excecoes', { params });
      if (!vigente()) return;
      const excecao = excecoes.find(item => item.usuarioId === usuarioId && item.data.slice(0, 10) === data && !item.canceladaEm);
      if (!excecao) { setErro('Exceção ativa não encontrada. Atualize o calendário.'); return; }
      await api.delete(`/v1/admin/jornada-excecoes/${excecao.id}`, { params });
      if (!vigente()) return;
      setEdicao(null); setRecarregar(v => v + 1);
    } catch (error) { if (vigente()) setErro(getApiErrorMessage(error, 'Não foi possível cancelar a exceção.')); }
    finally { if (vigente()) setSalvando(false); }
  };
  const usuarios = colaboradores.map(({ usuarioId: id, nome }) => ({ id, nome }));
  return <><h2>Calendário da equipe</h2><p className="text-muted">Consulte previsto e realizado e altere jornadas por data, sem modificar os registros de ponto.</p>{erro && <Alert variant="danger">{erro}</Alert>}{isSuperAdmin && <Form.Select aria-label="Restaurante ativo" value={restauranteId} onChange={(e) => { sessionStorage.setItem('restauranteId', e.target.value); setRestauranteId(e.target.value); setAreaId(''); setUsuarioId(''); }} className="mb-3"><option value="">Selecione um restaurante</option>{restaurantes.map((restaurante) => <option key={restaurante.id} value={restaurante.id}>{restaurante.nome}</option>)}</Form.Select>}{isSuperAdmin && !restauranteId ? <Alert variant="warning">Selecione um restaurante para consultar o calendário.</Alert> : <><Card className="mb-3"><Card.Body><Row className="g-2"><Col md={3}><Form.Label>Competência</Form.Label><Form.Control aria-label="Competência" type="month" value={competencia} onChange={(e) => setCompetencia(e.target.value)} /></Col><Col md={4}><Form.Label>Área</Form.Label><Form.Select aria-label="Área" value={areaId} onChange={(e) => { setAreaId(e.target.value); setUsuarioId(''); }}><option value="">Todas</option>{areas.map((area) => <option key={area.id} value={area.id}>{area.nome}</option>)}</Form.Select></Col><Col md={5}><Form.Label>Colaborador</Form.Label><Form.Select aria-label="Colaborador" value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)}><option value="">Todos</option>{usuarios.map((usuario) => <option key={usuario.id} value={usuario.id}>{usuario.nome}</option>)}</Form.Select></Col></Row></Card.Body></Card>{edicao && <Card className="mb-3"><Card.Body><Card.Title>Alterar jornada · {edicao.nome} · {edicao.data}</Card.Title><Row className="g-2"><Col><Form.Select aria-label="Tipo da alteração" value={tipo} onChange={(e) => setTipo(e.target.value as 'TRABALHO' | 'FOLGA')}><option value="TRABALHO">Trabalho</option><option value="FOLGA">Folga</option></Form.Select></Col>{tipo === 'TRABALHO' && <><Col><Form.Control aria-label="Entrada" type="time" value={entrada} onChange={(e) => setEntrada(e.target.value)} /></Col><Col><Form.Control aria-label="Saída" type="time" value={saida} onChange={(e) => setSaida(e.target.value)} /></Col><Col><Form.Select aria-label="Modalidade do intervalo" value={modalidadeIntervalo} onChange={(e) => setModalidadeIntervalo(e.target.value as ModalidadeIntervalo)}><option value="SEM_INTERVALO">Sem intervalo previsto</option><option value="HORARIO_PLANEJADO">Horário planejado</option><option value="DURACAO_FLEXIVEL">Duração flexível</option></Form.Select></Col>{modalidadeIntervalo === 'HORARIO_PLANEJADO' && <><Col><Form.Control aria-label="Início do intervalo" type="time" value={intervaloInicio} onChange={(e) => setIntervaloInicio(e.target.value)} /></Col><Col><Form.Control aria-label="Fim do intervalo" type="time" value={intervaloFim} onChange={(e) => setIntervaloFim(e.target.value)} /></Col></>}{modalidadeIntervalo === 'DURACAO_FLEXIVEL' && <><Col><Form.Control aria-label="Intervalo mínimo (minutos)" type="number" min="1" value={intervaloMinimo} onChange={(e) => setIntervaloMinimo(e.target.value)} /></Col><Col><Form.Control aria-label="Intervalo de referência (minutos)" type="number" min="1" value={intervaloReferencia} onChange={(e) => setIntervaloReferencia(e.target.value)} /></Col><Col><Form.Control aria-label="Intervalo máximo (minutos)" type="number" min="1" value={intervaloMaximo} onChange={(e) => setIntervaloMaximo(e.target.value)} /></Col></>}</>}<Col><Button disabled={salvando} onClick={() => void salvar()}>Confirmar alteração</Button></Col></Row></Card.Body></Card>}{carregando ? <Spinner animation="border" /> : <Table responsive hover><thead><tr><th>Colaborador</th><th>Área</th><th>Data</th><th>Planejado</th><th>Realizado</th><th>Modelo/vigência</th><th>Exceção/folga</th><th>Conflitos</th></tr></thead><tbody>{colaboradores.flatMap((colaborador) => colaborador.dias.map((dia) => <tr key={`${colaborador.usuarioId}-${dia.data}`}><td>{colaborador.nome}</td><td>{colaborador.areas.map((area) => area.nome).join(', ') || '—'}</td><td>{dia.data}</td><td>{dia.foraDoVinculo ? 'Fora do vínculo' : dia.minutosPrevistos === null ? 'Sem referência' : horas(dia.minutosPrevistos)}{dia.overnight && ' (overnight)'}</td><td>{horas(dia.minutosRealizados)}</td><td>{dia.fonteJornada?.tipo === 'MODELO' ? `Modelo v${dia.fonteJornada.versao}` : dia.fonteJornada?.tipo ?? '—'}{dia.vigencia && ` · desde ${dia.vigencia.inicio}`}</td><td>{[dia.excecao ? 'Exceção' : '', dia.classificacao?.tipo ?? ''].filter(Boolean).join(' · ') || '—'}</td><td><span role="status" aria-label={dia.conflitos.ativo ? `Conflito: ${dia.conflitos.motivos.join(', ')}` : 'Sem conflitos'}>{dia.conflitos.ativo ? dia.conflitos.motivos.join(', ') : '—'}</span></td><td><Button size="sm" disabled={salvando || dia.foraDoVinculo} onClick={() => abrirEdicao(colaborador, dia)}>Alterar jornada</Button>{dia.excecao && <Button size="sm" variant="outline-danger" disabled={salvando} onClick={() => void cancelarExcecao(colaborador.usuarioId, dia.data)}>Cancelar exceção</Button>}</td></tr>))}</tbody></Table>}</>}</>;
}
