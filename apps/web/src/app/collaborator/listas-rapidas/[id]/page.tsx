'use client';

import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Form, Spinner } from 'react-bootstrap';
import { useParams, useRouter } from 'next/navigation';
import api, { getApiErrorMessage } from '@/lib/api';

type Item = { id: number; nome: string; quantidade?: number; unidade?: string; prioridade: string; observacao?: string };
type Lista = { id: number; nome: string; status: string; mensagemAdmin?: string; respondidoEm?: string; itens: Item[] };
const prioridades = ['baixa', 'prevencao', 'normal', 'alta', 'urgente'];

export default function ListaRapidaDetailPage() {
  const { id } = useParams<{ id: string }>(); const router = useRouter();
  const [lista, setLista] = useState<Lista>(); const [nome, setNome] = useState(''); const [quantidade, setQuantidade] = useState(''); const [erro, setErro] = useState('');
  const carregar = useCallback(async () => { try { setLista((await api.get(`/v1/collaborator/listas-rapidas/${id}`)).data); } catch (e) { setErro(getApiErrorMessage(e, 'Lista rápida não encontrada')); } }, [id]);
  useEffect(() => { carregar(); }, [carregar]);
  const adicionar = async (e: FormEvent) => { e.preventDefault(); try { await api.post(`/v1/collaborator/listas-rapidas/${id}/itens`, { nome, quantidade: quantidade ? Number(quantidade) : undefined }); setNome(''); setQuantidade(''); carregar(); } catch (e) { setErro(getApiErrorMessage(e, 'Erro ao adicionar item')); } };
  const editar = async (item: Item, prioridade: string) => { await api.patch(`/v1/collaborator/listas-rapidas/itens/${item.id}`, { prioridade, observacao: item.observacao }); carregar(); };
  const remover = async (item: Item) => { await api.delete(`/v1/collaborator/listas-rapidas/itens/${item.id}`); carregar(); };
  const compartilhar = async () => { try { const { data } = await api.get(`/v1/collaborator/listas-rapidas/${id}/compartilhar`); await navigator.clipboard.writeText(data.texto); window.open(`https://wa.me/?text=${encodeURIComponent(data.texto)}`, '_blank', 'noopener,noreferrer'); } catch (e) { setErro(getApiErrorMessage(e, 'Erro ao gerar texto')); } };
  const submeter = async () => { try { await api.post(`/v1/collaborator/listas-rapidas/${id}/submeter`); carregar(); } catch (e) { setErro(getApiErrorMessage(e, 'Erro ao submeter')); } };
  const excluir = async () => { try { await api.delete(`/v1/collaborator/listas-rapidas/${id}`); router.push('/collaborator/listas-rapidas'); } catch (e) { setErro(getApiErrorMessage(e, 'Erro ao excluir')); } };
  if (!lista) return <main className="container py-4">{erro ? <Alert variant="danger">{erro}</Alert> : <Spinner animation="border" />}</main>;
  const rascunho = lista.status === 'RASCUNHO';
  return <main className="container py-4"><Link href="/collaborator/listas-rapidas">Voltar</Link><h1>{lista.nome}</h1><p>Status: {lista.status}</p>{lista.mensagemAdmin && <Alert variant="info">Resposta administrativa: {lista.mensagemAdmin}</Alert>}{erro && <Alert variant="danger">{erro}</Alert>}
    <ul className="list-group mb-3">{lista.itens.map((item) => <li key={item.id} className="list-group-item d-flex gap-2 align-items-center"><span className="flex-grow-1">{item.nome} · {item.quantidade ?? ''} {item.unidade ?? ''}</span>{rascunho && <><Form.Select aria-label={`Prioridade ${item.nome}`} value={item.prioridade} onChange={(e) => editar(item, e.target.value)}>{prioridades.map((p) => <option key={p}>{p}</option>)}</Form.Select><Button variant="outline-danger" onClick={() => remover(item)}>Remover</Button></>}</li>)}</ul>
    {rascunho && <Form className="d-flex gap-2 mb-3" onSubmit={adicionar}><Form.Control required value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Item do catálogo ou temporário" /><Form.Control value={quantidade} onChange={(e) => setQuantidade(e.target.value)} type="number" min="0" placeholder="Quantidade" /><Button type="submit">Adicionar</Button></Form>}
    <div className="d-flex gap-2"><Button variant="outline-secondary" onClick={compartilhar}>Copiar texto / abrir WhatsApp</Button>{rascunho && <><Button onClick={submeter} disabled={!lista.itens.length}>Submeter</Button><Button variant="outline-danger" onClick={excluir}>Excluir rascunho</Button></>}</div><small className="d-block mt-2 text-muted">Texto gerado e copiado; nenhuma mensagem é enviada.</small>
  </main>;
}
