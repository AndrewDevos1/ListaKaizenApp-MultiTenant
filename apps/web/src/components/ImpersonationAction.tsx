'use client';

import React, { useState } from 'react';
import { Alert, Button } from 'react-bootstrap';
import { useAuth } from '@/contexts/AuthContext';
import { getApiErrorMessage } from '@/lib/api';

export default function ImpersonationAction({ user, restauranteId }: {
  user: { id: number; nome: string; role: string; ativo: boolean; aprovado: boolean };
  restauranteId: number | null;
}) {
  const { isSuperAdmin, impersonate } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  if (!isSuperAdmin || !user.ativo || !user.aprovado || !['ADMIN', 'COLLABORATOR'].includes(user.role)
    || !Number.isSafeInteger(restauranteId) || !restauranteId || restauranteId <= 0) return null;
  return <div>
    <Button size="sm" variant="outline-warning" disabled={pending} onClick={async () => {
      if (!window.confirm(`Personificar ${user.nome} (${user.role}) no restaurante #${restauranteId}?`)) return;
      setPending(true); setError('');
      try { await impersonate(user.id, restauranteId); }
      catch (err) { setError(getApiErrorMessage(err, 'Não foi possível iniciar a personificação.')); setPending(false); }
    }}>Personificar</Button>
    {error && <Alert variant="danger" role="alert">{error}</Alert>}
  </div>;
}
