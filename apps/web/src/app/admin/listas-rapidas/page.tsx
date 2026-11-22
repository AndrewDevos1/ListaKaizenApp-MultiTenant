'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Form, Spinner } from 'react-bootstrap';
import api, { getApiErrorMessage } from '@/lib/api';

type Lista = { id:number; nome:string; status:string; usuario:{nome:string}; itens: unknown[] };
export default function AdminListasRapidasPage() {
  const [listas, setListas] = useState<Lista[]>([]); const [status, setStatus] = useState('PENDENTE'); const [erro, setErro] = useState(''); const [loading, setLoading] = useState(true);
  const carregar = useCallback(async () => { try { setLoading(true); setListas((await api.get('/v1/admin/listas-rapidas', { params: { status } })).data); } catch (e) { setErro(getApiErrorMessage(e, 'Erro ao carregar listas')); } finally { setLoading(false); } }, [status]);
  useEffect(() => { carregar(); }, [carregar]);
  return <main className="container py-4"><h1>Revisão de listas rápidas</h1>{erro && <Alert variant="danger">{erro}</Alert>}<Form.Select className="mb-3" value={status} onChange={(e) => setStatus(e.target.value)}><option>PENDENTE</option><option>APROVADO</option><option>REJEITADO</option><option>ARQUIVADO</option></Form.Select>{loading ? <Spinner animation="border" /> : <ul className="list-group">{listas.map((l) => <li className="list-group-item d-flex justify-content-between" key={l.id}><span>{l.nome} · {l.usuario?.nome} · {l.status} · {l.itens.length} itens</span><Link href={`/admin/listas-rapidas/${l.id}`}><Button size="sm">Revisar</Button></Link></li>)}</ul>}</main>;
}
