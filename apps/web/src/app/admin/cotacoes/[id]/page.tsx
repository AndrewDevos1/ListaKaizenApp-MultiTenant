'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Alert, Button, Form, Spinner, Table } from 'react-bootstrap';
import api, { getApiErrorMessage } from '@/lib/api';

type Item = { id: number; qtdSolicitada: number; precoUnitario?: number; item: { nome: string; unidadeMedida: string }; fornecedor?: { nome: string } };
type Cotacao = { id: number; titulo?: string; status: string; itens: Item[] };

export default function CotacaoDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [cotacao, setCotacao] = useState<Cotacao>(); const [erro, setErro] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState<number>();
  const carregar = useCallback(async () => { try { setCotacao((await api.get<Cotacao>(`/v1/admin/cotacoes/${id}`)).data); } catch (e) { setErro(getApiErrorMessage(e, 'Não foi possível carregar cotação')); } }, [id]);
  useEffect(() => { void carregar(); }, [carregar]);
  const salvar = async (item: Item, valor: string) => {
    const precoUnitario = Number(valor.replace(',', '.'));
    if (!Number.isFinite(precoUnitario) || precoUnitario <= 0) { setErro('Informe preço unitário positivo'); return; }
    setBusy(item.id); try { await api.put(`/v1/admin/cotacao-itens/${item.id}`, { precoUnitario }); setOk('Preço salvo somente nesta cotação.'); await carregar(); } catch (e) { setErro(getApiErrorMessage(e, 'Não foi possível salvar preço')); } finally { setBusy(undefined); }
  };
  if (!cotacao) return erro ? <Alert variant="danger">{erro}</Alert> : <Spinner animation="border" />;
  return <div style={{ padding: '1.5rem' }}><h1 className="h3">Cotação #{cotacao.id}</h1><p className="text-muted">{cotacao.titulo || 'Sem título'} · {cotacao.status}</p>
    {erro && <Alert variant="danger" dismissible onClose={() => setErro('')}>{erro}</Alert>}{ok && <Alert variant="success" dismissible onClose={() => setOk('')}>{ok}</Alert>}
    <Table responsive><thead><tr><th>Item</th><th>Fornecedor</th><th>Quantidade</th><th>Preço unitário</th><th /></tr></thead><tbody>{cotacao.itens.map((item) => <Linha key={item.id} item={item} busy={busy === item.id} salvar={salvar} />)}</tbody></Table>
  </div>;
}
function Linha({ item, busy, salvar }: { item: Item; busy: boolean; salvar: (item: Item, valor: string) => Promise<void> }) {
  const [valor, setValor] = useState(item.precoUnitario?.toString() ?? '');
  return <tr><td>{item.item.nome} <small className="text-muted">({item.item.unidadeMedida})</small></td><td>{item.fornecedor?.nome || '—'}</td><td>{item.qtdSolicitada}</td><td><Form.Control aria-label={`Preço ${item.item.nome}`} value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" /></td><td><Button size="sm" disabled={busy} onClick={() => void salvar(item, valor)}>Salvar preço</Button></td></tr>;
}
