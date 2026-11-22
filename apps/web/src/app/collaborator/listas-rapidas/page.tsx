'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button, Form, Spinner } from 'react-bootstrap';
import api, { getApiErrorMessage } from '@/lib/api';

type Lista = { id: number; nome: string; status: string; itens: unknown[] };

export default function ListasRapidasPage() {
  const [listas, setListas] = useState<Lista[]>([]);
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState('');
  const [loading, setLoading] = useState(true);
  const carregar = async () => {
    try { setListas((await api.get('/v1/collaborator/listas-rapidas')).data); }
    catch (e) { setErro(getApiErrorMessage(e, 'Erro ao carregar listas rápidas')); }
    finally { setLoading(false); }
  };
  useEffect(() => { carregar(); }, []);
  const criar = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/v1/collaborator/listas-rapidas', { nome });
      window.location.assign(`/collaborator/listas-rapidas/${data.id}`);
    } catch (err) { setErro(getApiErrorMessage(err, 'Erro ao criar lista rápida')); }
  };
  if (loading) return <div className="text-center py-5"><Spinner animation="border" /></div>;
  return <main className="container py-4"><h1>Listas rápidas</h1>{erro && <Alert variant="danger">{erro}</Alert>}
    <Form className="d-flex gap-2 mb-4" onSubmit={criar}><Form.Control required value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome da lista" /><Button type="submit">Criar rascunho</Button></Form>
    {listas.length === 0 ? <p>Nenhuma lista rápida.</p> : <ul className="list-group">{listas.map((lista) => <li className="list-group-item d-flex justify-content-between" key={lista.id}><span>{lista.nome} · {lista.status} · {lista.itens.length} itens</span><Link href={`/collaborator/listas-rapidas/${lista.id}`}>Abrir</Link></li>)}</ul>}
  </main>;
}
