'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, Card, Container, Form, Spinner } from 'react-bootstrap';
import { useAuth } from '@/contexts/AuthContext';
import api, { getApiErrorMessage } from '@/lib/api';

type RestaurantProfile = {
  nome: string; tipoEstabelecimento: string; quantidadeFuncionarios: number | null;
  cep: string; rua: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string;
};
const empty: RestaurantProfile = { nome: '', tipoEstabelecimento: '', quantidadeFuncionarios: null, cep: '', rua: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' };
const fields = [
  ['nome', 'Nome do restaurante'], ['tipoEstabelecimento', 'Tipo de estabelecimento'],
  ['cep', 'CEP'], ['rua', 'Rua'], ['numero', 'Número'], ['complemento', 'Complemento'],
  ['bairro', 'Bairro'], ['cidade', 'Cidade'], ['uf', 'UF'],
] as const;

function RestaurantProfileForm() {
  const { user } = useAuth();
  const onboarding = useSearchParams().get('onboarding') === '1';
  const [form, setForm] = useState<RestaurantProfile>(empty);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!user || user.role !== 'ADMIN') { setLoading(false); return; }
    let active = true;
    api.get<Partial<RestaurantProfile> & { restaurante?: Partial<RestaurantProfile> }>('/restaurantes/profile')
      .then(({ data }) => { if (active) {
        const source = data.restaurante ?? data;
        setForm(Object.fromEntries(Object.keys(empty).map((key) => [key, source[key as keyof RestaurantProfile] ?? empty[key as keyof RestaurantProfile]])) as RestaurantProfile);
        setLoaded(true);
      } })
      .catch((err) => { if (active) { setLoaded(false); setError(getApiErrorMessage(err, 'Não foi possível carregar o perfil.')); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!loaded) return;
    setSaving(true); setError(''); setMessage('');
    if (form.cep && !/^\d{5}-?\d{3}$/.test(form.cep)) { setError('CEP inválido.'); setSaving(false); return; }
    if (form.uf && !/^[A-Za-z]{2}$/.test(form.uf)) { setError('UF deve conter duas letras.'); setSaving(false); return; }
    try {
      await api.put('/restaurantes/profile', Object.fromEntries(Object.entries({ ...form, nome: form.nome.trim(), uf: form.uf?.toUpperCase() }).filter(([key]) => key !== 'nome' || !!form.nome.trim()).map(([key, value]) => [key, value === '' ? null : value])));
      setMessage('Perfil do restaurante salvo.');
    } catch (err) { setError(getApiErrorMessage(err, 'Não foi possível salvar o perfil.')); }
    finally { setSaving(false); }
  };
  if (!user || user.role !== 'ADMIN') return <Container className="py-4"><Alert variant="warning">Disponível apenas para administradores do restaurante.</Alert></Container>;
  return <Container className="py-4" style={{ maxWidth: 680 }}>
    <Card><Card.Body>
      <h1 className="h3">Perfil do restaurante</h1>
      <p className="text-muted">Esses dados são opcionais. Você pode preenchê-los depois nas configurações.</p>
      {loading ? <Spinner animation="border" /> : !loaded ? <>
        <Alert variant="danger" role="alert">{error || 'Não foi possível carregar o perfil.'}</Alert>
        <Button type="button" onClick={() => window.location.reload()}>Tentar novamente</Button>
        {onboarding && <Link className="ms-3" href="/admin/dashboard">Pular por enquanto</Link>}
      </> : <Form onSubmit={submit}>
        {error && <Alert variant="danger" role="alert">{error}</Alert>}
        {message && <Alert variant="success" role="status">{message}</Alert>}
        {fields.map(([key, label]) => <Form.Group key={key} className="mb-3" controlId={key}>
          <Form.Label>{label}</Form.Label>
          <Form.Control value={form[key] ?? ''} maxLength={key === 'uf' ? 2 : undefined} autoComplete={key === 'cep' ? 'postal-code' : key === 'rua' ? 'street-address' : undefined} onChange={(e) => setForm((previous) => ({ ...previous, [key]: e.target.value }))} />
        </Form.Group>)}
        <Form.Group className="mb-3" controlId="quantidadeFuncionarios">
          <Form.Label>Quantidade de funcionários</Form.Label>
          <Form.Control type="number" min={0} step={1} value={form.quantidadeFuncionarios ?? ''} onChange={(e) => setForm((previous) => ({ ...previous, quantidadeFuncionarios: e.target.value === '' ? null : Number(e.target.value) }))} />
        </Form.Group>
        <div className="d-flex gap-3 align-items-center"><Button type="submit" disabled={saving}>{saving ? 'Salvando...' : 'Salvar perfil'}</Button>
          {onboarding && <Link href="/admin/dashboard">Pular por enquanto</Link>}
        </div>
      </Form>}
    </Card.Body></Card>
  </Container>;
}

export default function RestaurantProfilePage() {
  return <Suspense fallback={<Container className="py-4"><Spinner animation="border" /></Container>}><RestaurantProfileForm /></Suspense>;
}
