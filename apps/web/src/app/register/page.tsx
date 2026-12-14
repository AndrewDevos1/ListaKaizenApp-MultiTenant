'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Form, Button, Alert, Spinner } from 'react-bootstrap';
import styles from './register.module.css';
import { registerRestaurant } from '@/lib/restaurant-registration';
import { requestVerification } from '@/lib/email-verification';

export default function RegisterPage() {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [restauranteNome, setRestauranteNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [username, setUsername] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const legalApproved = process.env.NEXT_PUBLIC_LEGAL_APPROVED === 'true';
  const [error, setError] = useState('');
  const [registered, setRegistered] = useState(false);
  const [resent, setResent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!legalApproved || !acceptedTerms) return;
    if (senha !== confirmarSenha) {
      setError('As senhas não coincidem.');
      return;
    }
    setLoading(true);
    try {
      const response = await registerRestaurant({ nome: nome.trim(), email: email.trim().toLowerCase(), senha, restauranteNome: restauranteNome.trim(), telefone: telefone.trim(), ...(username.trim() ? { username: username.trim() } : {}), acceptedTerms: true, termsVersion: '2026-12-13-draft-1', privacyVersion: '2026-12-13-draft-1' });
      if (!response.ok) throw new Error('Falha no cadastro');
      setRegistered(true);
      setSenha('');
      setConfirmarSenha('');
    } catch {
      setError('Não foi possível criar a conta. Confira os dados e tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    try {
      const response = await requestVerification(email.trim().toLowerCase());
      if (!response.ok) throw new Error('Falha no reenvio');
    } catch {
      setError('Não foi possível solicitar o reenvio. Tente novamente.');
      return;
    } finally {
      setResending(false);
    }
    setResent(true);
  };

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <aside className={styles.intro}>
          <Link href="/" className={styles.brand} aria-label="Gestão Kaizen — início">
            <Image src="/icons/icon-512.png" alt="" width={48} height={48} className={styles.symbol} />
            Gestão Kaizen<span>.</span>
          </Link>
          <div className={styles.introCopy}>
            <span className={styles.eyebrow}>SEU RESTAURANTE, MAIS ORGANIZADO</span>
            <h1>Um novo jeito de cuidar do dia a dia.</h1>
            <p>Reúna listas, rotinas e equipe em um só lugar. Comece com os dados do seu restaurante.</p>
            <div className={styles.steps}><span>01 <strong>Crie sua conta</strong></span><span>02 <strong>Confirme seu e-mail</strong></span><span>03 <strong>Organize a operação</strong></span></div>
          </div>
          <p className={styles.introFooter}>Gestão Kaizen · Mais organização para sua equipe.</p>
        </aside>
        <section className={styles.panel} aria-labelledby="register-title">
          <div className={styles.panelInner}>
          <span className={styles.kicker}>COMECE POR AQUI</span>
          <h2 id="register-title">Cadastrar restaurante</h2>
          <p className={styles.subtitle}>Preencha os dados abaixo para criar seu espaço de gestão.</p>
          {!legalApproved && <Alert variant="warning" role="status">Cadastro temporariamente indisponível: termos e política de privacidade aguardam aprovação jurídica.</Alert>}
          {error && <Alert variant="danger" role="alert">{error}</Alert>}
          {registered ? (
            <>
              <Alert variant="success" role="status">Confira seu e-mail para verificar a conta antes de entrar.</Alert>
              {resent && <Alert variant="info" role="status">Se houver uma conta elegível, enviaremos um novo e-mail de verificação.</Alert>}
              <Button variant="outline-primary" className="w-100" onClick={handleResend} disabled={resending}>
                {resending ? <Spinner size="sm" animation="border" /> : 'Reenviar e-mail de verificação'}
              </Button>
            </>
          ) : (
            <Form onSubmit={handleSubmit} className={styles.form}>
              <div className={styles.sectionHeading}><span>01 / SEU NEGÓCIO</span><h3>Dados do responsável e restaurante</h3></div>
              <div className={styles.fieldGrid}>
              <Form.Group className="mb-3" controlId="nome">
                <Form.Label>Nome</Form.Label>
                <Form.Control type="text" autoComplete="name" value={nome} onChange={(e) => setNome(e.target.value)} required />
              </Form.Group>
              <Form.Group className="mb-3" controlId="email">
                <Form.Label>E-mail</Form.Label>
                <Form.Control type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </Form.Group>
              <Form.Group className="mb-3" controlId="restauranteNome">
                <Form.Label>Nome do restaurante</Form.Label>
                <Form.Control type="text" value={restauranteNome} onChange={(e) => setRestauranteNome(e.target.value)} required />
              </Form.Group>
              <Form.Group className="mb-3" controlId="telefone">
                <Form.Label>Telefone</Form.Label>
                <Form.Control type="tel" autoComplete="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} required />
              </Form.Group>
              </div>
              <div className={styles.sectionHeading}><span>02 / SUA CONTA</span><h3>Dados de acesso</h3></div>
              <div className={styles.fieldGrid}>
              <Form.Group className="mb-3" controlId="senha">
                <Form.Label>Senha</Form.Label>
                <Form.Control type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} minLength={8} required />
                <Button variant="link" type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}>{showPassword ? 'Ocultar senha' : 'Mostrar senha'}</Button>
              </Form.Group>
              <Form.Group className="mb-3" controlId="confirmarSenha">
                <Form.Label>Confirmar senha</Form.Label>
                <Form.Control type="password" autoComplete="new-password" value={confirmarSenha} onChange={(e) => setConfirmarSenha(e.target.value)} minLength={6} required />
              </Form.Group>

              <Form.Group className="mb-3" controlId="username">
                <Form.Label>Nome de usuário (opcional)</Form.Label>
                <Form.Control value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
              </Form.Group>
              </div>
              <Form.Check className="mb-3" id="acceptedTerms" type="checkbox" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} disabled={!legalApproved} label="Aceito os Termos de Uso e declaro ciência da Política de Privacidade" required />
              <p><Link href="/terms">Termos de uso</Link> · <Link href="/privacy">Política de privacidade</Link></p>
              <Button variant="primary" type="submit" className={styles.submit} disabled={loading || !legalApproved || !acceptedTerms}>
                {loading ? <Spinner size="sm" animation="border" /> : 'Cadastrar restaurante'}
              </Button>
            </Form>
          )}
          <p className="text-center mt-3 mb-0">Já tem conta? <Link href="/login">Fazer login</Link></p>
          <p className="text-center mt-2 mb-0"><Link href="/">Voltar ao início</Link></p>
          </div>
        </section>
      </div>
    </main>
  );
}
