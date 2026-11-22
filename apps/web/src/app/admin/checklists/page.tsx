'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Spinner } from 'react-bootstrap';
import api, { getApiErrorMessage } from '@/lib/api';

type Checklist = { id: number; status: string; nomeSnapshot?: string; submissao?: { lista: { nome: string } }; listaRapida?: { nome: string }; _count: { itens: number } };
export default function ChecklistsPage() { const [checklists, setChecklists] = useState<Checklist[]>([]); const [erro, setErro] = useState(''); const carregar = useCallback(async () => { try { setChecklists((await api.get('/v1/admin/checklists')).data); } catch (e) { setErro(getApiErrorMessage(e, 'Erro ao carregar checklists')); } }, []); useEffect(() => { carregar(); }, [carregar]); return <main className="container py-4"><h1>Checklists de compras</h1>{erro && <Alert variant="danger">{erro}</Alert>}{!checklists.length && !erro ? <Spinner animation="border" /> : <ul className="list-group">{checklists.map((checklist) => <li className="list-group-item d-flex justify-content-between" key={checklist.id}><span>{checklist.nomeSnapshot ?? checklist.listaRapida?.nome ?? checklist.submissao?.lista.nome ?? `Checklist #${checklist.id}`} · {checklist.status} · {checklist._count.itens} itens</span><Link href={`/admin/checklists/${checklist.id}`}>Abrir</Link></li>)}</ul>}</main>; }
