'use client';

import api, { getApiErrorMessage } from '@/lib/api';
import { useEffect, useState } from 'react';
import { Alert, Card, Col, Form, Row, Spinner, Table } from 'react-bootstrap';

type Area = { id: number; nome: string };
type Dia = { data: string; minutosPrevistos: number; minutosRealizados: number; pendente: boolean; excecao: boolean; overnight: boolean; vigencia: { inicio: string; fim: string | null } | null; fonteJornada: { tipo: string; modeloId?: number; versao?: number } | null; classificacao: { tipo: string } | null; batidas: { tipo: string }[]; saldoOperacionalMinutos: number | null };
type Colaborador = { usuarioId: number; nome: string; areas: Area[]; dias: Dia[] };
const horas = (minutos: number) => `${String(Math.floor(Math.abs(minutos) / 60)).padStart(2, '0')}:${String(Math.abs(minutos) % 60).padStart(2, '0')}`;
const competenciaAtual = () => { const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(new Date()); const parte = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((item) => item.type === tipo)?.value; return `${parte('year')}-${parte('month')}`; };

export default function CalendarioEquipePage() {
  const [competencia, setCompetencia] = useState(competenciaAtual);
  const [areaId, setAreaId] = useState('');
  const [usuarioId, setUsuarioId] = useState('');
  const [areas, setAreas] = useState<Area[]>([]);
  const [colaboradores, setColaboradores] = useState<Colaborador[]>([]);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  useEffect(() => { void (async () => { try { const { data } = await api.get<Area[]>('/v1/areas'); setAreas(data); } catch { setErro('Não foi possível carregar as áreas.'); } })(); }, []);
  useEffect(() => { void (async () => { setCarregando(true); setErro(''); try { const { data } = await api.get<{ colaboradores: Colaborador[] }>('/v1/admin/espelho-ponto/calendario', { params: { competencia, ...(areaId ? { areaId } : {}), ...(usuarioId ? { usuarioId } : {}) } }); setColaboradores(data.colaboradores); } catch (error) { setErro(getApiErrorMessage(error, 'Não foi possível carregar o calendário.')); } finally { setCarregando(false); } })(); }, [competencia, areaId, usuarioId]);
  const usuarios = colaboradores.map(({ usuarioId: id, nome }) => ({ id, nome }));
  return <><h2>Calendário da equipe</h2><p className="text-muted">Consulta somente leitura. Previsto e realizado não alteram o ponto.</p>{erro && <Alert variant="danger">{erro}</Alert>}<Card className="mb-3"><Card.Body><Row className="g-2"><Col md={3}><Form.Label>Competência</Form.Label><Form.Control aria-label="Competência" type="month" value={competencia} onChange={(e) => setCompetencia(e.target.value)} /></Col><Col md={4}><Form.Label>Área</Form.Label><Form.Select aria-label="Área" value={areaId} onChange={(e) => { setAreaId(e.target.value); setUsuarioId(''); }}><option value="">Todas</option>{areas.map((area) => <option key={area.id} value={area.id}>{area.nome}</option>)}</Form.Select></Col><Col md={5}><Form.Label>Colaborador</Form.Label><Form.Select aria-label="Colaborador" value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)}><option value="">Todos</option>{usuarios.map((usuario) => <option key={usuario.id} value={usuario.id}>{usuario.nome}</option>)}</Form.Select></Col></Row></Card.Body></Card>{carregando ? <Spinner animation="border" /> : <Table responsive hover><thead><tr><th>Colaborador</th><th>Área</th><th>Data</th><th>Planejado</th><th>Realizado</th><th>Modelo/vigência</th><th>Exceção/folga</th><th>Conflitos</th></tr></thead><tbody>{colaboradores.flatMap((colaborador) => colaborador.dias.filter((dia) => dia.minutosPrevistos || dia.minutosRealizados || dia.classificacao || dia.batidas.length).map((dia) => <tr key={`${colaborador.usuarioId}-${dia.data}`}><td>{colaborador.nome}</td><td>{colaborador.areas.map((area) => area.nome).join(', ') || '—'}</td><td>{dia.data}</td><td>{horas(dia.minutosPrevistos)}{dia.overnight && ' (overnight)'}</td><td>{horas(dia.minutosRealizados)}</td><td>{dia.fonteJornada?.tipo === 'MODELO' ? `Modelo v${dia.fonteJornada.versao}` : dia.fonteJornada?.tipo ?? '—'}{dia.vigencia && ` · desde ${dia.vigencia.inicio}`}</td><td>{[dia.excecao ? 'Exceção' : '', dia.classificacao?.tipo ?? ''].filter(Boolean).join(' · ') || '—'}</td><td>{dia.pendente ? 'Batida aberta' : dia.saldoOperacionalMinutos === null ? 'Em aberto' : dia.saldoOperacionalMinutos !== 0 ? `Saldo ${horas(dia.saldoOperacionalMinutos)}` : '—'}</td></tr>))}</tbody></Table>}</>;
}
