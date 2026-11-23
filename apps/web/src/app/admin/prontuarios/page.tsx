'use client';

import { dataBR } from '@/lib/formatar';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Form, Spinner, Table } from 'react-bootstrap';
import api, { getApiErrorMessage } from '@/lib/api';

type Funcionario = { id: number; nome: string; ativo: boolean };
type Atestado = { id: number; inicio: string; fim: string; horaInicio?: string; horaFim?: string; motivo: string; situacao: string; criadoEm: string; decididoEm?: string; observacaoDecisao?: string; criadoPor: { nome: string }; decididoPor?: { nome: string } };
type Ausencia = { id: number; data: string; tipo: string; motivo?: string; atualizadoEm: string; classificadoPor: { nome: string } };
type Documento = { id: number; nome: string; tipo: string; tamanho: number; criadoEm: string };
type Prontuario = { funcionario: Funcionario; atestados: Atestado[]; ausencias: Ausencia[] };

export default function ProntuariosPage() {
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [funcionarioId, setFuncionarioId] = useState('');
  const [prontuario, setProntuario] = useState<Prontuario | null>(null);
  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [documentosIndisponiveis, setDocumentosIndisponiveis] = useState(false);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [consultando, setConsultando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [baixando, setBaixando] = useState<number | null>(null);

  const carregarFuncionarios = useCallback(async () => { try { setCarregando(true); const { data } = await api.get<Funcionario[]>('/v1/admin/usuarios', { params: { role: 'COLLABORATOR' } }); setFuncionarios(data); } catch (error) { setErro(getApiErrorMessage(error, 'Erro ao carregar funcionários.')); } finally { setCarregando(false); } }, []);
  useEffect(() => { void carregarFuncionarios(); }, [carregarFuncionarios]);

  async function consultar() {
    if (!funcionarioId) return;
    setConsultando(true); setErro(''); setProntuario(null); setDocumentos([]); setDocumentosIndisponiveis(false);
    try {
      const { data } = await api.get<Prontuario>(`/v1/admin/prontuarios/${funcionarioId}`); setProntuario(data);
      try { const docs = await api.get<Documento[]>(`/v1/admin/prontuarios/${funcionarioId}/documentos`); setDocumentos(docs.data); } catch (error: any) { if (error?.response?.status === 503) setDocumentosIndisponiveis(true); else setErro(getApiErrorMessage(error, 'Erro ao consultar documentos.')); }
    } catch (error) { setErro(getApiErrorMessage(error, 'Erro ao consultar prontuário.')); } finally { setConsultando(false); }
  }

  async function enviarDocumento() {
    if (!arquivo || !funcionarioId) return;
    setEnviando(true); setErro('');
    try { const body = new FormData(); body.append('file', arquivo); const { data } = await api.post<Documento>(`/v1/admin/prontuarios/${funcionarioId}/documentos`, body); setDocumentos((atual) => [data, ...atual]); setArquivo(null); }
    catch (error: any) { if (error?.response?.status === 503) setDocumentosIndisponiveis(true); setErro(getApiErrorMessage(error, 'Não foi possível enviar o documento.')); } finally { setEnviando(false); }
  }

  async function baixarDocumento(documento: Documento) {
    if (!funcionarioId) return;
    setBaixando(documento.id); setErro('');
    try {
      const { data } = await api.get(`/v1/admin/prontuarios/${funcionarioId}/documentos/${documento.id}`, { responseType: 'blob' });
      const url = URL.createObjectURL(data); const link = document.createElement('a'); link.href = url; link.download = documento.nome; link.click(); URL.revokeObjectURL(url);
    } catch (error) { setErro(getApiErrorMessage(error, 'Não foi possível baixar o documento.')); } finally { setBaixando(null); }
  }

  return <main className="container py-4"><h1 className="h3 mb-2">Prontuário funcional</h1><p className="text-muted">Histórico de atestados e ausências.</p>{erro && <Alert variant="danger">{erro}</Alert>}<Card className="mb-4"><Card.Body><Form className="row g-2" onSubmit={(event) => { event.preventDefault(); void consultar(); }}><Form.Group className="col-md-6"><Form.Label>Funcionário</Form.Label><Form.Select value={funcionarioId} onChange={(event) => setFuncionarioId(event.target.value)} required disabled={carregando}><option value="">Selecione</option>{funcionarios.map((funcionario) => <option key={funcionario.id} value={funcionario.id}>{funcionario.nome}{funcionario.ativo ? '' : ' (desligado)'}</option>)}</Form.Select></Form.Group><div className="col-md-2 align-self-end"><Button type="submit" disabled={!funcionarioId || consultando}>{consultando ? 'Consultando…' : 'Consultar'}</Button></div></Form></Card.Body></Card>{carregando && <Spinner animation="border" />}{prontuario && <><h2 className="h5">{prontuario.funcionario.nome} {!prontuario.funcionario.ativo && <span className="text-muted">(desligado)</span>}</h2><Card className="mb-4"><Card.Body><Card.Title>Documentos</Card.Title>{documentosIndisponiveis ? <Alert variant="warning">Documentos indisponíveis. O armazenamento privado não está configurado.</Alert> : <><Form className="d-flex gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); void enviarDocumento(); }}><Form.Control type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setArquivo((e.target as HTMLInputElement).files?.[0] ?? null)} disabled={enviando} /><Button type="submit" disabled={!arquivo || enviando}>{enviando ? 'Enviando…' : 'Enviar'}</Button></Form><Table responsive hover><thead><tr><th>Nome</th><th>Tipo</th><th>Tamanho</th><th>Ação</th></tr></thead><tbody>{documentos.map((d) => <tr key={d.id}><td>{d.nome}</td><td>{d.tipo}</td><td>{d.tamanho}</td><td><Button size="sm" variant="outline-primary" onClick={() => { void baixarDocumento(d); }} disabled={baixando === d.id}>{baixando === d.id ? 'Baixando…' : 'Baixar'}</Button></td></tr>)}{!documentos.length && <tr><td colSpan={4}>Nenhum documento.</td></tr>}</tbody></Table></>}</Card.Body></Card><Card className="mb-4"><Card.Body><Card.Title>Atestados</Card.Title><Table responsive hover><thead><tr><th>Período</th><th>Motivo</th><th>Situação</th><th>Registrado por</th><th>Decisão</th></tr></thead><tbody>{prontuario.atestados.map((atestado) => <tr key={atestado.id}><td>{dataBR(atestado.inicio)} a {dataBR(atestado.fim)} {atestado.horaInicio && `${atestado.horaInicio}-${atestado.horaFim}`}</td><td>{atestado.motivo}</td><td>{atestado.situacao}</td><td>{atestado.criadoPor.nome}</td><td>{atestado.decididoPor ? `${atestado.decididoPor.nome} em ${dataBR(atestado.decididoEm)}` : '—'}{atestado.observacaoDecisao ? ` — ${atestado.observacaoDecisao}` : ''}</td></tr>)}{!prontuario.atestados.length && <tr><td colSpan={5}>Nenhum atestado.</td></tr>}</tbody></Table></Card.Body></Card><Card><Card.Body><Card.Title>Ausências</Card.Title><Table responsive hover><thead><tr><th>Data</th><th>Classificação</th><th>Motivo</th><th>Classificado por</th></tr></thead><tbody>{prontuario.ausencias.map((ausencia) => <tr key={ausencia.id}><td>{dataBR(ausencia.data)}</td><td>{ausencia.tipo}</td><td>{ausencia.motivo || '—'}</td><td>{ausencia.classificadoPor.nome}</td></tr>)}{!prontuario.ausencias.length && <tr><td colSpan={4}>Nenhuma ausência.</td></tr>}</tbody></Table></Card.Body></Card></>}</main>;
}
