'use client';

import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import styles from './Dashboard.module.css';
import { FaClipboardList } from 'react-icons/fa';
import { useEffect, useMemo, useState } from 'react';
import api from '@/lib/api';
import { Lista } from 'shared';
import { Spinner } from 'react-bootstrap';
import InstallAppButton from '@/components/InstallAppButton';
import PushNotificationButton from '@/components/PushNotificationButton';
import PontoCard from '../ponto/PontoCard';

export default function CollaboratorDashboard() {
  const { user } = useAuth();
  const enabled = !!user && user.modulos?.moduloFuncionarios !== false;
  const context = `${user?.id}:${user?.role}:${user?.restauranteId}:${enabled}`;
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [listas, setListas] = useState<Lista[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setListas([]);
    setError(null);
    setSnapshot(null);
    if (!enabled) { setLoading(false); return; }
    const load = async () => {
      try {
        setLoading(true);
        const { data } = await api.get<Lista[]>('/v1/collaborator/minhas-listas');
        if (!active) return;
        setListas(data.slice().reverse());
        setSnapshot(context);
      } catch (err: any) {
        if (!active) return;
        setSnapshot(context);
        setError(err?.response?.data?.message || 'Erro ao carregar listas');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [enabled, context]);

  const widgets = useMemo(
    () => [
      {
        id: 1,
        title: 'Listas Disponíveis',
        value: listas.length.toString(),
        icon: FaClipboardList,
        color: 'widgetBlue',
      },

    ],
    [listas.length],
  );

  return (
    <div className={styles.dashboardWrapper}>
      <div className={styles.pageContainer}>
        <div className={styles.pageHeader}>
          <div>
            <h1 className={styles.pageTitle}>Meu Dashboard</h1>
            <p className={styles.pageSubtitle}>Bem-vindo, {user?.nome}!</p>
          </div>
          <div className="d-flex align-items-center gap-2">
            <PushNotificationButton />
            <InstallAppButton />
          </div>
        </div>

        {user?.modulos?.moduloPonto === true && <PontoCard />}
        {!enabled && <p>Módulo de listas indisponível para este restaurante.</p>}
        {enabled && snapshot === context && !loading && !error && <div className={styles.widgetsGrid}>
          {widgets.map((widget) => {
            const Icon = widget.icon;
            return (
              <div key={widget.id} className={`${styles.widgetCard} ${styles[widget.color]}`}>
                <div className={styles.widgetHeader}>
                  <div className={styles.widgetIcon}>
                    <Icon />
                  </div>
                </div>

                <h3 className={styles.widgetTitle}>{widget.title}</h3>
                <div className={styles.widgetValue}>{widget.value}</div>
              </div>
            );
          })}
        </div>}

        {enabled && <div className={styles.quickLinksSection}>
          <h2 className={styles.sectionTitle}>Links Rápidos</h2>
          <div className={styles.linksGrid}>
            <Link href="/collaborator/listas" className={styles.linkButton}>
              Ver Minhas Listas
            </Link>

          </div>
        </div>}

        {enabled && <div className={styles.listsPreviewSection}>
          <h2 className={styles.sectionTitle}>Listas Recentes</h2>
          {snapshot === context && error && <div className={styles.errorBox}>{error}</div>}
          {loading || snapshot !== context ? (
            <div className={styles.loadingBox}>
              <Spinner animation="border" size="sm" className="me-2" />
              Carregando...
            </div>
          ) : !error ? (
            <div className={styles.listsList}>
              {listas.slice(0, 3).map((lista) => (
                <Link key={lista.id} href={`/collaborator/listas/${lista.id}`} className={styles.listCard}>
                  <h3 className={styles.listCardTitle}>{lista.nome}</h3>
                  <p className={styles.listCardMeta}>ID #{lista.id}</p>
                </Link>
              ))}
              {listas.length === 0 && <p className={styles.listCardMeta}>Nenhuma lista disponível</p>}
            </div>
          ) : null}
        </div>}
      </div>
    </div>
  );
}
