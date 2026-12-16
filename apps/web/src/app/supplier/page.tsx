'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import SessionSettings from '@/components/SessionSettings';
import api from '@/lib/api';

type Item = { id: number; nome: string; unidadeMedida: string; precoAtual: string | number | null };

export default function SupplierPage() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace(`/login?returnUrl=${encodeURIComponent('/supplier')}`);
      return;
    }
    if (user.role !== 'SUPPLIER') {
      router.replace('/');
      return;
    }
    api.get<Item[]>('/v1/supplier/catalog').then(({ data }) => setItems(data)).catch(() => setError('Acesso indisponível. Entre novamente.'));
  }, [loading, router, user]);

  if (loading || user?.role !== 'SUPPLIER') return null;
  return <main style={{ maxWidth: 720, margin: '2rem auto', padding: '1rem' }}>
    <h1>Portal do fornecedor</h1>
    <p>{user.nome}</p>
    <button className="btn btn-outline-secondary mb-2" onClick={() => void logout()}>Sair</button>
    <details className="mb-3"><summary>Configurações</summary><SessionSettings /></details>
    {error ? <p role="alert">{error}</p> : <table><thead><tr><th>Item</th><th>Unidade</th><th>Preço</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{item.nome}</td><td>{item.unidadeMedida}</td><td>{item.precoAtual ?? '-'}</td></tr>)}</tbody></table>}
  </main>;
}
