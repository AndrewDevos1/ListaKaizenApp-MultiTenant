'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Spinner } from 'react-bootstrap';
import { FaBell } from 'react-icons/fa';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/lib/api';
import styles from './NotificationBell.module.css';

interface Notificacao {
  id: number;
  tipo: string;
  mensagem: string;
  lida: boolean;
  criadoEm: string;
  deepLink?: string | null;
}

function formatarData(isoString: string): string {
  try {
    const date = new Date(isoString);
    const agora = new Date();
    const diffMs = agora.getTime() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    const diffH = Math.floor(diffMin / 60);
    const diffD = Math.floor(diffH / 24);

    if (diffMin < 1) return 'Agora mesmo';
    if (diffMin < 60) return `${diffMin} min atrás`;
    if (diffH < 24) return `${diffH}h atrás`;
    if (diffD < 7) return `${diffD}d atrás`;
    return date.toLocaleDateString('pt-BR');
  } catch {
    return isoString;
  }
}

export default function NotificationBell({ inactive = false }: { inactive?: boolean } = {}) {
  const { user } = useAuth();
  const query = useSearchParams();
  const selected = query.get('restauranteId');
  const restauranteId = user?.role === 'SUPER_ADMIN'
    ? (selected && /^[1-9]\d*$/.test(selected) && Number.isSafeInteger(Number(selected)) ? Number(selected) : null)
    : user?.restauranteId;
  const context = useMemo(() => ({}), [user?.id, user?.role, restauranteId]);
  const currentContext = useRef<object | null>(context);
  currentContext.current = context;
  const available = !!user && !!restauranteId && !inactive;
  const countRequest = useRef(0);
  const listRequest = useRef(0);
  const mutating = useRef(false);
  const [countError, setCountError] = useState('');
  const [listError, setListError] = useState('');
  const router = useRouter();
  const [count, setCount] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0 });
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const updateDropdownPosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;

    const rect = btn.getBoundingClientRect();
    const width = 340;
    const margin = 8;
    let left = rect.right - width;
    if (left < margin) left = margin;

    const maxLeft = window.innerWidth - width - margin;
    if (left > maxLeft) left = Math.max(margin, maxLeft);

    setDropdownPos({
      top: rect.bottom + 8,
      left,
    });
  }, []);

  const fetchCount = useCallback(async () => {
    if (!available || mutating.current) return;
    const request = ++countRequest.current;
    try {
      const { data } = await api.get<{ count: number }>('/v1/notificacoes/count', { params: { restauranteId } });
      if (context !== currentContext.current || request !== countRequest.current) return;
      setCount(data.count);
      setCountError('');
    } catch {
      if (context !== currentContext.current || request !== countRequest.current) return;
      setCount(null);
      setCountError('Erro ao carregar notificações.');
    }
  }, [available, restauranteId, context]);

  const fetchNotificacoes = useCallback(async (cursor?: string, append = false, preserveError = false) => {
    if (!available || mutating.current) return;
    const request = ++listRequest.current;
    setLoadingList(true);
    if (!preserveError) setListError('');
    try {
      const { data } = await api.get<{ data: Notificacao[]; nextCursor: string | null }>('/v1/notificacoes', { params: { cursor, limit: 20, restauranteId } });
      if (context !== currentContext.current || request !== listRequest.current) return;
      setNotificacoes((prev: Notificacao[]) => append ? [...prev, ...data.data.filter((item: Notificacao) => !prev.some((existing) => existing.id === item.id))] : data.data);
      setNextCursor(data.nextCursor);
    } catch {
      if (context !== currentContext.current || request !== listRequest.current) return;
      setListError('Erro ao carregar notificações.');
      setNextCursor(null);
    } finally {
      if (context === currentContext.current && request === listRequest.current) setLoadingList(false);
    }
  }, [available, restauranteId, context]);

  // Poll count a cada 30 segundos
  useEffect(() => {
    currentContext.current = context;
    mutating.current = false;
    setLoadingList(false);
    setMarkingAll(false);
    setClearingAll(false);
    setCount(null);
    setNotificacoes([]);
    setNextCursor(null);
    setOpen(false);
    setCountError('');
    setListError('');
    if (!available) return;
    fetchCount();
    const interval = setInterval(fetchCount, 30000);
    return () => { currentContext.current = null; clearInterval(interval); };
  }, [fetchCount, available, context]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Fechar ao clicar fora
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const clicouNoBotao = wrapperRef.current?.contains(target);
      const clicouNoDropdown = dropdownRef.current?.contains(target);
      if (!clicouNoBotao && !clicouNoDropdown) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const handleToggle = () => {
    if (!open) {
      fetchNotificacoes();
      updateDropdownPosition();
    }
    setOpen((prev) => !prev);
  };

  useEffect(() => {
    if (!open) return;

    updateDropdownPosition();
    const onWindowChange = () => updateDropdownPosition();
    window.addEventListener('resize', onWindowChange);
    window.addEventListener('scroll', onWindowChange, true);

    return () => {
      window.removeEventListener('resize', onWindowChange);
      window.removeEventListener('scroll', onWindowChange, true);
    };
  }, [open, updateDropdownPosition]);

  const beginMutation = () => {
    if (!available || context !== currentContext.current || mutating.current) return false;
    mutating.current = true;
    ++countRequest.current;
    ++listRequest.current;
    setLoadingList(false);
    setNextCursor(null);
    return true;
  };
  const endMutation = () => {
    if (context !== currentContext.current) return;
    mutating.current = false;
    setMarkingAll(false);
    setClearingAll(false);
    void fetchCount();
    void fetchNotificacoes(undefined, false, true);
  };

  const handleMarcarLida = async (id: number) => {
    if (!beginMutation()) return;
    try {
      await api.put(`/v1/notificacoes/${id}/lida`, undefined, { params: { restauranteId } });
      if (context !== currentContext.current) return;
      setNotificacoes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, lida: true } : n)),
      );
      setCount((prev) => prev === null ? null : Math.max(0, prev - 1));
    } catch {
      if (context === currentContext.current) setListError('Erro ao atualizar notificações.');
    } finally {
      endMutation();
    }
  };

  const handleMarcarTodas = async () => {
    if (!beginMutation()) return;
    setMarkingAll(true);
    try {
      await api.put('/v1/notificacoes/marcar-todas', undefined, { params: { restauranteId } });
      if (context !== currentContext.current) return;
      setNotificacoes((prev) => prev.map((n) => ({ ...n, lida: true })));
      setCount(0);
    } catch {
      if (context === currentContext.current) setListError('Erro ao atualizar notificações.');
    } finally {
      endMutation();
    }
  };

  const handleLimparTodas = async () => {
    if (notificacoes.length === 0 || !beginMutation()) return;
    setClearingAll(true);
    try {
      await api.delete('/v1/notificacoes/limpar', { params: { restauranteId } });
      if (context !== currentContext.current) return;
      setNotificacoes([]);
      setCount(0);
    } catch {
      if (context === currentContext.current) setListError('Erro ao atualizar notificações.');
    } finally {
      endMutation();
    }
  };

  const abrirNotificacao = (n: Notificacao) => {
    if (!n.lida) void handleMarcarLida(n.id);
    if (n.deepLink?.startsWith('/') && !n.deepLink.startsWith('//')) {
      const target = new URL(n.deepLink, window.location.origin);
      if (target.origin !== window.location.origin) return;
      if (user?.role === 'SUPER_ADMIN' && restauranteId) target.searchParams.set('restauranteId', String(restauranteId));
      router.push(`${target.pathname}${target.search}${target.hash}`);
      setOpen(false);
    }
  };
  const temNaoLidas = count !== null && count > 0;

  return (
    <div className={styles.bellWrapper} ref={wrapperRef}>
      <button
        ref={buttonRef}
        className={styles.bellButton}
        onClick={handleToggle}
        disabled={!available}
        aria-label={inactive ? 'Notificações indisponíveis para Super Admin' : `Notificacoes${temNaoLidas ? ` (${count} nao lidas)` : ''}`}
        title={inactive ? 'Notificações globais em definição' : available ? 'Notificacoes' : 'Selecione um restaurante para notificações'}
        type="button"
      >
        <FaBell />
        {temNaoLidas && (
          <span className={styles.badge}>{count !== null && count > 99 ? '99+' : count}</span>
        )}
      </button>

      {!available && !inactive && <span>Selecione um restaurante para notificações.</span>}
      {countError && <span role="alert">{countError} <button onClick={fetchCount}>Tentar novamente</button></span>}
      {mounted &&
        open &&
        createPortal(
          <div
            ref={dropdownRef}
            className={styles.dropdown}
            style={{
              top: `${dropdownPos.top}px`,
              left: `${dropdownPos.left}px`,
            }}
          >
            <div className={styles.dropdownHeader}>
              <p className={styles.dropdownTitle}>Notificacoes</p>
              <div className={styles.headerActions}>
                <button
                  className={styles.markAllBtn}
                  onClick={handleMarcarTodas}
                  disabled={markingAll || clearingAll || !temNaoLidas}
                  type="button"
                >
                  {markingAll ? 'Marcando...' : 'Marcar todas'}
                </button>
                <button
                  className={styles.clearBtn}
                  onClick={handleLimparTodas}
                  disabled={clearingAll || markingAll || notificacoes.length === 0}
                  type="button"
                >
                  {clearingAll ? 'Limpando...' : 'Limpar'}
                </button>
              </div>
            </div>

            <div className={styles.notificationList}>
              {listError ? <div role="alert">{listError} <button onClick={() => fetchNotificacoes()}>Tentar novamente</button></div> : loadingList ? (
                <div className={styles.loadingState}>
                  <Spinner animation="border" size="sm" />
                </div>
              ) : notificacoes.length === 0 ? (
                <div className={styles.emptyState}>Nenhuma notificacao</div>
              ) : (
                notificacoes.map((n) => (
                  <div
                    key={n.id}
                    className={`${styles.notificationItem} ${!n.lida ? styles.unread : ''}`}
                    onClick={() => abrirNotificacao(n)}
                    role={n.deepLink || !n.lida ? 'button' : undefined}
                    tabIndex={n.deepLink || !n.lida ? 0 : undefined}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirNotificacao(n); }
                    }}
                  >
                    <span
                      className={`${styles.notificationDot} ${n.lida ? styles.notificationDotRead : ''}`}
                    />
                    <div className={styles.notificationContent}>
                      <p className={styles.notificationMessage}>{n.mensagem}</p>
                      <p className={styles.notificationDate}>
                        {formatarData(n.criadoEm)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
            {nextCursor && (
              <div className={styles.headerActions}>
                <button className={styles.markAllBtn} type="button" disabled={loadingList} onClick={() => fetchNotificacoes(nextCursor, true)}>Carregar mais</button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
