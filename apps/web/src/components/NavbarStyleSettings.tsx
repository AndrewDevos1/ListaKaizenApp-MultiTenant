'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Form, Spinner } from 'react-bootstrap';
import { useAuth } from '@/contexts/AuthContext';
import api, { getApiErrorMessage, getApiErrorStatus } from '@/lib/api';
import { getNavbarStyleLabel, setNavbarStyle, type NavbarStyle } from '@/lib/navbarStyle';

export default function NavbarStyleSettings({ admin }: { admin: boolean }) {
  const { user } = useAuth();
  const permitted = admin ? user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' : user?.role === 'COLLABORATOR';
  const token = typeof window === 'undefined' ? null : localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken');
  const identity = `${user?.id}:${user?.restauranteId}:${user?.impersonating}:${token}`;
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const [state, setState] = useState<{ identity: string; style: NavbarStyle; selected: NavbarStyle } | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    if (!permitted) return;
    setSaving(false);
    setError('');
    setState(null);
    let active = true;
    const current = identity;
    api.get<{ style: NavbarStyle }>('/v1/auth/navbar-style')
      .then(({ data }) => {
        if (!active || identityRef.current !== current || token !== (localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken'))) return;
        if (data.style !== 'current' && data.style !== 'next') throw new Error('Estilo inválido');
        setState({ identity: current, style: data.style, selected: data.style });
        setError('');
      })
      .catch((err: unknown) => {
        if (!active || identityRef.current !== current || token !== (localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken'))) return;
        setError(getApiErrorStatus(err) === 403 ? 'Acesso negado.' : getApiErrorMessage(err, 'Não foi possível carregar a preferência. Tente novamente.'));
      });
    return () => { active = false; };
  }, [identity, permitted, generation, token]);

  if (!permitted) return <Alert variant="danger" role="alert">Acesso negado para este papel.</Alert>;
  const ready = state?.identity === identity ? state : null;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!ready || saving || identityRef.current !== identity || token !== (localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken'))) return;
    const current = identity;
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put<{ style: NavbarStyle }>('/v1/auth/navbar-style', { style: ready.selected });
      if (identityRef.current !== current || token !== (localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken'))) return;
      if (data.style !== ready.selected) throw new Error('Resposta inesperada');
      setState({ identity: current, style: data.style, selected: data.style });
      setNavbarStyle(data.style, user?.id);
    } catch (err) {
      if (identityRef.current === current && token === (localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken'))) setError(getApiErrorMessage(err, 'Não foi possível salvar a preferência. Tente novamente.'));
    } finally {
      if (identityRef.current === current) setSaving(false);
    }
  }

  return <section aria-label="Configurações da conta" className="p-3">
    <h1>Configurações</h1>
    <p>Preferências da conta{user?.impersonating ? ` de ${user.nome} (restaurante ${user.restauranteId})` : ''}. O tema deste aparelho permanece local e não é alterado aqui.</p>
    <Card><Card.Body>
      <Card.Title>Estilo do menu</Card.Title>
      {error && <Alert variant="danger" role="alert">{error} <Button variant="link" onClick={() => setGeneration(n => n + 1)}>Tentar novamente</Button></Alert>}
      {!ready && !error && <p role="status"><Spinner size="sm" /> Carregando preferência…</p>}
      {ready && <Form onSubmit={save}>
        <Form.Group controlId="navbar-style"><Form.Label>Visualização do menu</Form.Label>
          <Form.Select value={ready.selected} disabled={saving} onChange={event => setState({ ...ready, selected: event.target.value as NavbarStyle })}>
            <option value="current">{getNavbarStyleLabel('current')}</option>
            <option value="next">{getNavbarStyleLabel('next')}</option>
          </Form.Select>
        </Form.Group>
        <Button type="submit" className="mt-3" disabled={saving || ready.selected === ready.style}>{saving ? 'Salvando…' : 'Salvar preferência'}</Button>
      </Form>}
    </Card.Body></Card>
  </section>;
}
