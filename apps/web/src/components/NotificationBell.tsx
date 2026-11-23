'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Spinner } from 'react-bootstrap';
import { FaBell } from 'react-icons/fa';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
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

export default function NotificationBell() {
  const router = useRouter();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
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
    try {
      const { data } = await api.get<{ count: number }>('/v1/notificacoes/count');
      setCount(data.count);
    } catch {
      // silencioso para nao poluir o console em cada poll
    }
  }, []);

  const fetchNotificacoes = useCallback(async (pagina = 1) => {
    setLoadingList(true);
    try {
      const { data } = await api.get<{ data: Notificacao[]; pages: number }>('/v1/notificacoes', { params: { page: pagina, limit: 20 } });
      setNotificacoes(data.data);
      setPage(pagina);
      setPages(data.pages);
    } catch {
      setNotificacoes([]);
    } finally {
      setLoadingList(false);
    }
  }, []);

  // Poll count a cada 30 segundos
  useEffect(() => {
    fetchCount();
    const interval = setInterval(fetchCount, 30000);
    return () => clearInterval(interval);
  }, [fetchCount]);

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

  const handleMarcarLida = async (id: number) => {
    try {
      await api.put(`/v1/notificacoes/${id}/lida`);
      setNotificacoes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, lida: true } : n)),
      );
      setCount((prev) => Math.max(0, prev - 1));
    } catch {
      // silencioso
    }
  };

  const handleMarcarTodas = async () => {
    setMarkingAll(true);
    try {
      await api.put('/v1/notificacoes/marcar-todas');
      setNotificacoes((prev) => prev.map((n) => ({ ...n, lida: true })));
      setCount(0);
    } catch {
      // silencioso
    } finally {
      setMarkingAll(false);
    }
  };

  const handleLimparTodas = async () => {
    if (notificacoes.length === 0) return;
    setClearingAll(true);
    try {
      await api.delete('/v1/notificacoes/limpar');
      setNotificacoes([]);
      setCount(0);
    } catch {
      // silencioso
    } finally {
      setClearingAll(false);
    }
  };

  const abrirNotificacao = (n: Notificacao) => {
    if (!n.lida) void handleMarcarLida(n.id);
    if (n.deepLink) { router.push(n.deepLink); setOpen(false); }
  };
  const temNaoLidas = count > 0;

  return (
    <div className={styles.bellWrapper} ref={wrapperRef}>
      <button
        ref={buttonRef}
        className={styles.bellButton}
        onClick={handleToggle}
        aria-label={`Notificacoes${temNaoLidas ? ` (${count} nao lidas)` : ''}`}
        title="Notificacoes"
        type="button"
      >
        <FaBell />
        {temNaoLidas && (
          <span className={styles.badge}>{count > 99 ? '99+' : count}</span>
        )}
      </button>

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
              {loadingList ? (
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
            {pages > 1 && (
              <div className={styles.headerActions}>
                <button className={styles.markAllBtn} type="button" disabled={page === 1 || loadingList} onClick={() => fetchNotificacoes(page - 1)}>Anterior</button>
                <span>{page}/{pages}</span>
                <button className={styles.markAllBtn} type="button" disabled={page === pages || loadingList} onClick={() => fetchNotificacoes(page + 1)}>Próxima</button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
