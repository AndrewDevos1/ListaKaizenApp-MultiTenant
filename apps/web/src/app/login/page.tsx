'use client';

import { useState, FormEvent, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { getApiErrorMessage } from '@/lib/api';
import styles from './Login.module.css';
import { FaSpinner, FaEye, FaEyeSlash } from 'react-icons/fa';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [salvarDados, setSalvarDados] = useState(false);
  const [sessao, setSessao] = useState('padrao');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const router = useRouter();

  // Pré-preencher email salvo
  useEffect(() => {
    const emailSalvo = localStorage.getItem('loginEmail');
    if (emailSalvo) {
      setEmail(emailSalvo);
      setSalvarDados(true);
    }
    localStorage.removeItem('manterConectado');
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const user = await login(email, senha, sessao === 'nunca', sessao === 'curta' ? 15 : undefined);

      if (salvarDados) {
        localStorage.setItem('loginEmail', email);
      } else {
        localStorage.removeItem('loginEmail');
      }

      const pendente = sessionStorage.getItem('retomar-lista');
      sessionStorage.removeItem('retomar-lista');
      if (pendente && user.role === 'COLLABORATOR') {
        const [pessoa, restaurante, lista] = pendente.split(':');
        if (pessoa === String(user.id) && restaurante === String(user.restauranteId) && /^[1-9]\d*$/.test(lista)) {
          router.replace(`/collaborator/listas/${lista}`);
          return;
        }
      }
      const returnUrl = new URLSearchParams(window.location.search).get('returnUrl');
      const safeReturnUrl = returnUrl?.startsWith('/') && !returnUrl.startsWith('//') ? returnUrl : null;
      const roleReturnUrl = user.role === 'SUPPLIER'
        ? (safeReturnUrl?.startsWith('/supplier') ? safeReturnUrl : null)
        : (safeReturnUrl?.startsWith('/supplier') ? null : safeReturnUrl);
      router.push(roleReturnUrl ?? (user.role === 'SUPPLIER' ? '/supplier' : '/'));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Erro ao fazer login'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.loginWrapper}>
      <div className={styles.glassContainer}>
        <div className={styles.cardHeader}>
          <h1 className={styles.cardTitle}><img src="/brand/k-azul.svg" alt="" width="38" height="35" style={{ verticalAlign: 'middle', marginRight: 8 }} />Gestão Kaizen</h1>
          <p className={styles.cardSubtitle}>Organização para o seu restaurante</p>
        </div>

        {error && <div className={styles.errorMessage}>{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className={styles.formGroup}>
            <label htmlFor="email" className={styles.formLabel}>
              E-mail ou username
            </label>
            <input
              id="email"
              type="text"
              className={styles.formInput}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu@email.com ou username"
              autoComplete="username"
              required
            />
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="senha" className={styles.formLabel}>
              Senha
            </label>
            <div className={styles.passwordWrapper}>
              <input
                id="senha"
                type={mostrarSenha ? 'text' : 'password'}
                className={`${styles.formInput} ${styles.formInputWithBtn}`}
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                placeholder="Sua senha"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className={styles.eyeButton}
                onClick={() => setMostrarSenha((v) => !v)}
                aria-label={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
                tabIndex={-1}
              >
                {mostrarSenha ? <FaEyeSlash /> : <FaEye />}
              </button>
            </div>
          </div>

          <div className={styles.checkboxRow}>
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={salvarDados}
                onChange={(e) => setSalvarDados(e.target.checked)}
              />
              Salvar email
            </label>
          </div>
          <label htmlFor="tipoSessao" className={styles.formLabel}>Sessão neste dispositivo</label>
          <select id="tipoSessao" className={styles.formInput} value={sessao}
            onChange={event => setSessao(event.target.value)} aria-describedby="ajudaSessao">
            <option value="padrao">Minha preferência</option>
            <option value="nunca">Nunca sair</option>
            <option value="curta">Sair após 15 min</option>
          </select>
          <small id="ajudaSessao" className="d-block mb-3 mt-1" style={{ color: 'var(--text-secondary)' }}>
            {sessao === 'curta' ? 'Em aparelho compartilhado, saia também ao terminar de usar.'
              : sessao === 'nunca' ? 'Manter conectado neste dispositivo. Use apenas em aparelho pessoal.'
              : 'O padrão inicial mantém você conectado. Em aparelho compartilhado, escolha 15 min.'}
          </small>

          <button
            type="submit"
            className={styles.loginButton}
            disabled={loading}
          >
            {loading ? (
              <>
                <FaSpinner className={styles.spinner} />
                Entrando...
              </>
            ) : (
              'Entrar'
            )}
          </button>
        </form>

        <div className={styles.formLink}>
          <p className={styles.formLinkText}><Link href="/forgot-password">Esqueci minha senha</Link></p>
          <p className={styles.formLinkText}>
            Não tem conta? <Link href="/register">Registre-se</Link>
          </p>
          <p className={styles.formLinkText}><Link href="/">Voltar ao início</Link></p>
        </div>
      </div>
    </div>
  );
}
