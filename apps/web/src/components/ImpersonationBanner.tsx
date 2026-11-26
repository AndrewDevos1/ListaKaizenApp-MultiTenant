'use client';

import React, { useState } from 'react';
import { Alert, Button } from 'react-bootstrap';
import { useAuth } from '@/contexts/AuthContext';
import { getApiErrorMessage } from '@/lib/api';

export default function ImpersonationBanner() {
  const { user, endImpersonation } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  if (!user?.impersonating) return null;
  return <aside aria-label="Sessão de personificação" className="sticky-top bg-warning text-dark p-3" style={{ zIndex: 1020 }}>
    <div className="d-flex flex-wrap align-items-center gap-2">
      <strong>Personificação ativa: {user.nome} ({user.role}) — Restaurante #{user.restauranteId}</strong>
      <Button variant="dark" disabled={pending} onClick={async () => {
        setPending(true); setError('');
        try { await endImpersonation(); }
        catch (err) { setError(getApiErrorMessage(err, 'Não foi possível retornar. A sessão representada permanece ativa. Tente novamente ou saia.')); setPending(false); }
      }}>Voltar ao Super Admin</Button>
    </div>
    {error && <Alert variant="danger" className="mt-2 mb-0" role="alert">{error}</Alert>}
  </aside>;
}
