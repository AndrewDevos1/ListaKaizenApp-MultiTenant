'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { verifyEmail } from '@/lib/email-verification';
import styles from '../login/Login.module.css';

export default function VerifyEmailPage() {
  const [result, setResult] = useState('Clique para confirmar seu e-mail.');

  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    setToken(url.searchParams.get('token'));
    window.history.replaceState(window.history.state, '', url.pathname);
  }, []);

  async function confirm() {
    if (!token || busy) return;
    setBusy(true);
    setResult('Confirmando e-mail...');
    try {
      const response = await verifyEmail(token);
      if (response.ok) {
        setToken(null);
        setResult('E-mail confirmado. Entre novamente para atualizar sua sessão.');
      } else if (response.status === 400) {
        setToken(null);
        setResult('Link inválido ou expirado. Solicite uma nova confirmação.');
      } else {
        setResult('Não foi possível confirmar agora. Tente novamente mais tarde.');
      }
    } catch {
      setResult('Não foi possível confirmar agora. Tente novamente mais tarde.');
    } finally {
      setBusy(false);
    }
  }

  return <main className={styles.loginWrapper}>
    <div className={styles.glassContainer}>
      <img src="/brand/k-azul.svg" alt="Gestão Kaizen" width="38" height="35" />
      <h1 className={styles.cardTitle}>Confirmar e-mail</h1>
      <p role="status">{result}</p>
      <button type="button" disabled={!token || busy} onClick={confirm}>Confirmar e-mail</button>
      <div className={styles.formLink}><Link href="/login">Ir para o login</Link></div>
    </div>
  </main>;
}
