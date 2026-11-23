'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, Card, Form, Spinner, Table } from 'react-bootstrap';
import ProtectedRoute from '@/components/ProtectedRoute';
import api, { getApiErrorMessage } from '@/lib/api';

type Restaurante = { restaurante: { id: number; nome: string } };
type Funcionario = { id: number; nome: string };
type Documento = { id: number; nome: string; tipo: string; tamanho: number; criadoEm: string };
type Ponto = { id: number; tipo: string; registradoEm: string; dataOperacional: string };

export default function ContadorPage() {
  const [restaurantes, setRestaurantes] = useState<Restaurante[]>([]);
  const [restauranteId, setRestauranteId] = useState('');
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [funcionarioId, setFuncionarioId] = useState('');
  const [pontos, setPontos] = useState<Ponto[]>([]);
  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [espelho, setEspelho] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [consultando, setConsultando] = useState(false);

  useEffect(() => {
    api.get<Restaurante[]>('/v1/contador/restaurantes').then(({ data }) => {
      setRestaurantes(data); setRestauranteId(String(data[0]?.restaurante.id ?? ''));
    }).catch((e) => setErro(getApiErrorMessage(e, 'Não foi possível consultar os restaurantes autorizados.'))).finally(() => setCarregando(false));
  }, []);

  useEffect(() => {
    if (!restauranteId) return;
    setFuncionarioId(''); setPontos([]); setDocumentos([]); setEspelho(null); setErro(null);
    api.get<Funcionario[]>('/v1/contador/funcionarios', { params: { restauranteId } }).then(({ data }) => setFuncionarios(data)).catch((e) => setErro(getApiErrorMessage(e, 'Não foi possível consultar os funcionários autorizados.')));
  }, [restauranteId]);

  async function consultar(tipo: 'ponto' | 'espelho' | 'documentos') {
    if (!funcionarioId) return;
    setConsultando(true); setErro(null); setPontos([]); setDocumentos([]); setEspelho(null);
    try {
      const { data } = await api.get(`/v1/contador/funcionarios/${funcionarioId}/${tipo}`, { params: { restauranteId, ...(tipo === 'espelho' ? { competencia: new Date().toISOString().slice(0, 7) } : {}) } });
      if (tipo === 'ponto') setPontos(data); else if (tipo === 'documentos') setDocumentos(data); else setEspelho(`Competência ${new Date().toISOString().slice(0, 7)} consultada.`);
    } catch (e) { setErro(getApiErrorMessage(e, `Não foi possível consultar ${tipo}.`)); } finally { setConsultando(false); }
  }

  async function baixar(documento: Documento) {
    try {
      const resposta = await api.get(`/v1/contador/funcionarios/${funcionarioId}/documentos/${documento.id}`, { params: { restauranteId }, responseType: 'blob' });
      const url = URL.createObjectURL(resposta.data); const link = document.createElement('a'); link.href = url; link.download = documento.nome; link.click(); URL.revokeObjectURL(url);
    } catch (e) { setErro(getApiErrorMessage(e, 'Não foi possível baixar o documento.')); }
  }

  return <ProtectedRoute><Card><Card.Body><Card.Title>Consultas do contador</Card.Title>
    {carregando && <Spinner animation="border" size="sm" />} {erro && <Alert variant="danger">{erro}</Alert>}
    <Form.Select aria-label="Restaurante" value={restauranteId} onChange={(e) => setRestauranteId(e.target.value)} className="mb-3"><option value="">Selecione um restaurante</option>{restaurantes.map(({ restaurante }) => <option key={restaurante.id} value={restaurante.id}>{restaurante.nome}</option>)}</Form.Select>
    <Form.Select aria-label="Funcionário" value={funcionarioId} onChange={(e) => setFuncionarioId(e.target.value)} className="mb-3"><option value="">Selecione um funcionário</option>{funcionarios.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}</Form.Select>
    <div className="d-flex gap-2 flex-wrap mb-3"><Button disabled={!funcionarioId || consultando} onClick={() => consultar('ponto')}>Ponto</Button><Button disabled={!funcionarioId || consultando} onClick={() => consultar('espelho')}>Espelho mensal</Button><Button disabled={!funcionarioId || consultando} onClick={() => consultar('documentos')}>Documentos</Button></div>
    {espelho && <Alert variant="info">{espelho}</Alert>}
    {!!pontos.length && <Table responsive striped><thead><tr><th>Tipo</th><th>Registrado em</th><th>Data operacional</th></tr></thead><tbody>{pontos.map((p) => <tr key={p.id}><td>{p.tipo}</td><td>{new Date(p.registradoEm).toLocaleString('pt-BR')}</td><td>{new Date(p.dataOperacional).toLocaleDateString('pt-BR')}</td></tr>)}</tbody></Table>}
    {!!documentos.length && <Table responsive striped><thead><tr><th>Documento</th><th>Tipo</th><th>Tamanho</th><th /></tr></thead><tbody>{documentos.map((d) => <tr key={d.id}><td>{d.nome}</td><td>{d.tipo}</td><td>{d.tamanho} bytes</td><td><Button size="sm" onClick={() => baixar(d)}>Baixar</Button></td></tr>)}</tbody></Table>}
  </Card.Body></Card></ProtectedRoute>;
}
