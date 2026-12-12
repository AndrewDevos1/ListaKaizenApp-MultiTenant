'use client';

import { FormEvent, useState } from 'react';
import { Button, Form } from 'react-bootstrap';
import api from '@/lib/api';
import { requestVerification } from '@/lib/email-verification';
import { useAuth } from '@/contexts/AuthContext';

export default function ProtectedEmail({ email, emailVerifiedAt, emailVerificationRequired }: { email: string; emailVerifiedAt?: string | null; emailVerificationRequired?: boolean }) {
  const { user } = useAuth();
  const [newEmail, setNewEmail] = useState('');
  const [senhaAtual, setSenhaAtual] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const impersonating = !!user?.impersonating;

  async function change(event: FormEvent) {
    event.preventDefault();
    if (busy || impersonating || !newEmail.trim() || !senhaAtual) return;
    setBusy(true);
    setMessage('');
    try {
      await api.post('/v1/auth/email/change', { email: newEmail.trim(), senhaAtual });
      setNewEmail('');
      setMessage('Se a alteração puder ser processada, enviaremos uma confirmação ao novo e-mail. O endereço atual permanece ativo até confirmar.');
    } catch {
      setMessage('Não foi possível solicitar a alteração. Verifique os dados ou tente novamente mais tarde.');
    } finally {
      setSenhaAtual('');
      setBusy(false);
    }
  }

  async function resend() {
    if (busy || impersonating) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await requestVerification(email);
      if (!response.ok) throw new Error('Verification request failed');
      setMessage('Se a confirmação estiver pendente, enviaremos instruções.');
    } catch {
      setMessage('Não foi possível solicitar agora. Tente novamente mais tarde.');
    } finally {
      setBusy(false);
    }
  }

  return <section aria-label="E-mail da conta" className="mb-4">
    <p>E-mail atual: <strong>{email}</strong> — {emailVerifiedAt ? 'Verificado' : emailVerificationRequired ? 'Confirmação pendente' : 'Conta anterior à confirmação obrigatória'}</p>
    {emailVerificationRequired && !emailVerifiedAt && <Button type="button" variant="outline-primary" onClick={resend} disabled={busy || impersonating}>Reenviar confirmação</Button>}
    <Form onSubmit={change} className="mt-3">
      <Form.Group className="mb-3" controlId="novoEmail">
        <Form.Label>Novo e-mail</Form.Label>
        <Form.Control type="email" autoComplete="email" required value={newEmail} onChange={event => setNewEmail(event.target.value)} disabled={busy || impersonating} />
      </Form.Group>
      <Form.Group className="mb-3" controlId="senhaEmail">
        <Form.Label>Senha atual para alterar e-mail</Form.Label>
        <Form.Control type="password" autoComplete="current-password" required value={senhaAtual} onChange={event => setSenhaAtual(event.target.value)} disabled={busy || impersonating} />
      </Form.Group>
      <Button type="submit" disabled={busy || impersonating}>Solicitar alteração de e-mail</Button>
    </Form>
    {impersonating && <p>Alteração de credenciais indisponível durante personificação.</p>}
    {message && <p role="status" className="mt-2">{message}</p>}
  </section>;
}
