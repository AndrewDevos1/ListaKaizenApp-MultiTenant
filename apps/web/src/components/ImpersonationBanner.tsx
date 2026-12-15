'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button } from 'react-bootstrap';
import { useAuth } from '@/contexts/AuthContext';
import { getApiErrorMessage } from '@/lib/api';
import styles from './Sidebar.module.css';

export default function ImpersonationBanner({ restaurante }: { restaurante: string }) {
  const { user, endImpersonation } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = bar.current;
    const wrapper = element?.parentElement;
    if (!element || !wrapper) return;
    // A mensagem de erro pode quebrar em várias linhas no celular.
    const observer = new ResizeObserver(() => {
      wrapper.style.setProperty('--assisted-offset', `${element.offsetHeight}px`);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      wrapper.style.removeProperty('--assisted-offset');
    };
  }, [user?.impersonating]);

  if (!user?.impersonating) return null;
  const role = user.role === 'ADMIN' ? 'Administrador' : 'Colaborador';

  async function handleReturn() {
    setPending(true);
    setError('');
    try {
      await endImpersonation();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Não foi possível retornar. Tente novamente ou saia.'));
      setPending(false);
    }
  }

  return (
    <aside ref={bar} aria-label="Sessão de personificação" className={styles.assistedBar}>
      <div className={styles.assistedRow}>
        <div className={styles.assistedInfo}>
          <strong>Personificação ativa</strong>
          <span className={styles.assistedRole}>({role})</span>
          <span className={styles.assistedIdentity}>
            <span title={user.nome}>{user.nome}</span>
            <span title={restaurante}>{restaurante}</span>
          </span>
        </div>
        <Button type="button" size="sm" variant="dark" disabled={pending} onClick={handleReturn}>
          {pending ? 'Retornando…' : 'Retornar'}
        </Button>
      </div>
      {error && <div className="px-3 pb-2" role="alert">{error}</div>}
    </aside>
  );
}
