'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { resetPassword } from '@/lib/password-recovery';
import styles from '../login/Login.module.css';

export default function ResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const value = url.searchParams.get('token');
    // Remove the secret before any interaction, navigation, or client-side instrumentation.
    window.history.replaceState(window.history.state, '', url.pathname);
    setToken(value || '');
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (loading || !token) return;
    if (newPassword !== confirmPassword) {
      setError('As senhas não coincidem.');
      return;
    }
    if (newPassword.length < 8 || new TextEncoder().encode(newPassword).length > 72) {
      setError('Use pelo menos 8 caracteres e no máximo 72 bytes UTF-8.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await resetPassword(token, newPassword);
      if (response.ok) {
        setToken('');
        setNewPassword('');
        setConfirmPassword('');
        setDone(true);
      } else if (response.status === 400) {
        setError('Senha inválida ou link expirado. Confira os critérios e, se necessário, solicite outro link.');
      } else if (response.status === 410) {
        setToken('');
        setError('Link inválido ou expirado. Solicite um novo link.');
      } else {
        setError('Não foi possível redefinir a senha agora. Tente novamente.');
      }
    } catch {
      setError('Não foi possível redefinir a senha agora. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className={styles.loginWrapper}>
      <div className={styles.glassContainer}>
        <div className={styles.cardHeader}>
          <img src="/brand/k-azul.svg" alt="Gestão Kaizen" width="38" height="35" />
          <h1 className={styles.cardTitle}>Redefinir senha</h1>
          <p className={styles.cardSubtitle}>Escolha uma nova senha com pelo menos 8 caracteres e no máximo 72 bytes UTF-8.</p>
        </div>
        {done ? <p role="status">Senha redefinida. Entre com sua nova senha.</p> : token === null ? <p role="status">Carregando...</p> : !token ? (
          <p role="alert" className={styles.errorMessage}>{error || 'Link inválido ou expirado. Solicite um novo link.'} <Link href="/forgot-password">Solicitar novo link</Link></p>
        ) : (
          <form onSubmit={submit}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel} htmlFor="newPassword">Nova senha</label>
              <input id="newPassword" className={styles.formInput} type={visible ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.formLabel} htmlFor="confirmPassword">Confirmar nova senha</label>
              <input id="confirmPassword" className={styles.formInput} type={visible ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
            </div>
            <label className={styles.checkboxLabel}><input type="checkbox" checked={visible} onChange={(event) => setVisible(event.target.checked)} /> Mostrar senhas</label>
            {error && <p role="alert" className={styles.errorMessage}>{error}</p>}
            <button className={styles.loginButton} type="submit" disabled={loading}>{loading ? 'Salvando...' : 'Redefinir senha'}</button>
          </form>
        )}
        <div className={styles.formLink}><p className={styles.formLinkText}><Link href="/login">Voltar ao login</Link></p></div>
      </div>
    </main>
  );
}
