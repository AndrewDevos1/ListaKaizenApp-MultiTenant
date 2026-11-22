'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Form, Spinner, Table } from 'react-bootstrap';
import api, { getApiErrorMessage } from '@/lib/api';

type Fornecedor = { id: number; nome: string };
type Cotacao = { id: number; titulo?: string; status: string; criadoEm: string; _count: { itens: number } };

export default function CotacoesPage() {
  const [cotacoes, setCotacoes] = useState<Cotacao[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [fornecedorId, setFornecedorId] = useState('');
  const [titulo, setTitulo] = useState('');
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const [c, f] = await Promise.all([api.get<Cotacao[]>('/v1/admin/cotacoes'), api.get<Fornecedor[]>('/v1/admin/fornecedores', { params: { ativo: true } })]);
      setCotacoes(c.data); setFornecedores(f.data); setErro('');
    } catch (e) { setErro(getApiErrorMessage(e, 'Não foi possível carregar cotações')); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  const gerar = async () => {
    if (!fornecedorId) return;
    setBusy(true); setErro(''); setOk('');
    try {
      const { data } = await api.post<Cotacao>('/v1/admin/cotacoes', { fornecedorId: Number(fornecedorId), titulo: titulo || undefined });
      setOk(`Cotação #${data.id} gerada por déficit de estoque.`); setTitulo(''); await carregar();
    } catch (e) { setErro(getApiErrorMessage(e, 'Não foi possível gerar cotação')); }
    finally { setBusy(false); }
  };
  return <div style={{ padding: '1.5rem' }}>
    <h1 className="h3 mb-3">Cotações</h1>
    {erro && <Alert variant={erro.includes('Nenhum déficit') ? 'info' : 'danger'} dismissible onClose={() => setErro('')}>{erro}</Alert>}
    {ok && <Alert variant="success" dismissible onClose={() => setOk('')}>{ok}</Alert>}
    <Form className="d-flex gap-2 flex-wrap mb-4" onSubmit={(e) => { e.preventDefault(); void gerar(); }}>
      <Form.Select aria-label="Fornecedor" value={fornecedorId} onChange={(e) => setFornecedorId(e.target.value)} style={{ maxWidth: 280 }} required>
        <option value="">Selecione o fornecedor</option>{fornecedores.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
      </Form.Select>
      <Form.Control aria-label="Título" placeholder="Título (opcional)" value={titulo} onChange={(e) => setTitulo(e.target.value)} style={{ maxWidth: 280 }} />
      <Button type="submit" disabled={busy || !fornecedorId}>Gerar por déficit</Button>
    </Form>
    {loading ? <Spinner animation="border" /> : <Table responsive hover>
      <thead><tr><th>#</th><th>Título</th><th>Status</th><th>Itens</th><th>Criada em</th></tr></thead>
      <tbody>{cotacoes.map((c) => <tr key={c.id}><td><Link href={`/admin/cotacoes/${c.id}`}>#{c.id}</Link></td><td>{c.titulo || '—'}</td><td>{c.status}</td><td>{c._count.itens}</td><td>{new Date(c.criadoEm).toLocaleString('pt-BR')}</td></tr>)}
      {!cotacoes.length && <tr><td colSpan={5} className="text-center text-muted">Nenhuma cotação</td></tr>}</tbody>
    </Table>}
  </div>;
}
