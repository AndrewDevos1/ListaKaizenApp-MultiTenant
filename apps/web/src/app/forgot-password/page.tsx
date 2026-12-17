'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { forgotPassword } from '@/lib/password-recovery';
import { requestVerification } from '@/lib/email-verification';
import styles from '../login/Login.module.css';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [verification, setVerification] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const response = await (verification ? requestVerification(email.trim()) : forgotPassword(email.trim()));
      // Account-specific API errors are never shown on the public recovery page.
      if (response.ok) setSent(true);
      else setError('Não foi possível enviar agora. Tente novamente mais tarde.');
    } catch {
      setError('Não foi possível enviar agora. Tente novamente mais tarde.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className={styles.loginWrapper}>
      <div className={styles.glassContainer}>
        <div className={styles.cardHeader}>
          <img src="/brand/k-azul.svg" alt="Gestão Kaizen" width="38" height="35" />
          <h1 className={styles.cardTitle}>{verification ? 'Confirmar e-mail' : 'Recuperar senha'}</h1>
          <p className={styles.cardSubtitle}>Informe seu e-mail para receber instruções {verification ? 'de confirmação' : 'de recuperação'}.</p>
        </div>
        {sent ? <p role="status">Se existir uma conta elegível com esse e-mail, você receberá instruções {verification ? 'para confirmar seu e-mail' : 'para redefinir sua senha'}.</p> : (
          <form onSubmit={submit}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel} htmlFor="email">E-mail</label>
              <input className={styles.formInput} id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            </div>
            {error && <p role="alert" className={styles.errorMessage}>{error}</p>}
            <button className={styles.loginButton} type="submit" disabled={loading}>{loading ? 'Enviando...' : 'Enviar instruções'}</button>
            <button type="button" className={styles.formLinkText} disabled={loading} onClick={() => { setVerification(!verification); setError(''); }}>{verification ? 'Recuperar senha' : 'Reenviar confirmação de e-mail'}</button>
          </form>
        )}
        <div className={styles.formLink}><p className={styles.formLinkText}><Link href="/login">Voltar ao login</Link></p></div>
      </div>
    </main>
  );
}
