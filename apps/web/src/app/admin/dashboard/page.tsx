'use client';

import NextLink from 'next/link';
import { useSearchParams } from 'next/navigation';

function Link(props: React.ComponentProps<typeof NextLink>) {
  const { user } = useAuth();
  const query = useSearchParams();
  const id = query.get('restauranteId');
  const href = user?.role === 'SUPER_ADMIN' && id && /^[1-9]\d*$/.test(id) && typeof props.href === 'string'
    ? `${props.href}${props.href.includes('?') ? '&' : '?'}restauranteId=${encodeURIComponent(id)}` : props.href;
  return <NextLink {...props} href={href} />;
}
import { useAuth } from '@/contexts/AuthContext';
import { useEffect, useMemo, useState } from 'react';
import api from '@/lib/api';
import { Area, Item, Lista } from 'shared';
import styles from './Dashboard.module.css';
import {
  FaBoxes, FaMapMarkerAlt, FaList, FaChartBar, FaUsers,
  FaClipboardCheck, FaShoppingCart, FaUsersCog, FaBolt, FaTasks,
} from 'react-icons/fa';
import { Spinner } from 'react-bootstrap';
import InstallAppButton from '@/components/InstallAppButton';
import PushNotificationButton from '@/components/PushNotificationButton';

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface CoberturaJornadas { data: string; contagens: { total: number; livre: number; vigente: number; futura: number; semIntervalo: number; folga: number; ausencia: number; conflito: number } }
interface DashboardData {
  restauranteId: number | null | undefined;
  items: number;
  areas: number;
  listas: Lista[];
  listasRapidas: number;
  usuarios: number;
  submissoes: number;
  checklists: number;
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AdminDashboard() {
  const { user } = useAuth();
  const funcionariosEnabled =
    user?.role === 'SUPER_ADMIN' || user?.modulos?.moduloFuncionarios !== false;
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cobertura, setCobertura] = useState<CoberturaJornadas | null>(null);
  const [coberturaErro, setCoberturaErro] = useState(false);

  const query = useSearchParams();
  const selected = query.get('restauranteId');
  const restauranteId = user?.role === 'SUPER_ADMIN'
    ? (selected && /^[1-9]\d*$/.test(selected) && Number.isSafeInteger(Number(selected)) ? Number(selected) : null)
    : user?.restauranteId;
  const needsSelection = user?.role === 'SUPER_ADMIN' && !restauranteId;
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setData(null);
    setError(null);
    if (!user || !funcionariosEnabled || needsSelection) { setLoading(false); return; }
    const config = { params: { restauranteId } };
    const load = async () => {
      try {
        setLoading(true);
        setCoberturaErro(false);
        const [itemsRes, areasRes, listasRes, listasRapidasRes, usuariosRes, submissoesRes, checklistsRes, coberturaRes] = await Promise.all([
          api.get<Item[]>('/v1/items', config),
          api.get<Area[]>('/v1/areas', config),
          api.get<Lista[]>('/v1/listas', config),
          api.get<any[]>('/v1/admin/listas-rapidas', config),
          api.get<any[]>('/v1/admin/usuarios', config),
          api.get<any[]>('/v1/admin/submissoes', config),
          api.get<any[]>('/v1/admin/checklists', config),
          api.get<CoberturaJornadas>('/v1/admin/espelho-ponto/cobertura-jornadas', config).catch(() => null),
        ]);
        if (!active) return;
        setCobertura(coberturaRes?.data ?? null); setCoberturaErro(!coberturaRes);
        setData({
          restauranteId,
          items: itemsRes.data.length,
          areas: areasRes.data.length,
          listas: listasRes.data,
          listasRapidas: listasRapidasRes.data.length,
          usuarios: usuariosRes.data.length,
          submissoes: submissoesRes.data.length,
          checklists: checklistsRes.data.length,
        });
      } catch (err: any) {
        if (active) setError(err?.response?.data?.message || 'Erro ao carregar dados do dashboard');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [funcionariosEnabled, needsSelection, restauranteId, user?.id, retry]);

  return (
    <div className={styles.dashboardWrapper}>
      <div className={styles.pageContainer}>
        <div className={styles.pageHeader}>
          <div>
            <h1 className={styles.pageTitle}>Dashboard Admin</h1>
            <p className={styles.pageSubtitle}>Bem-vindo, {user?.nome}!</p>
          </div>
          <div className="d-flex align-items-center gap-2">
            <PushNotificationButton />
            <InstallAppButton />
          </div>
        </div>

        {needsSelection ? <p>Selecione um restaurante no <NextLink href="/admin/global">Dashboard Global</NextLink> para abrir o Dashboard Admin.</p> : !funcionariosEnabled ? <p>Módulo de listas indisponível para este restaurante.</p> : loading ? (
          <div className={styles.loadingBox}>
            <Spinner animation="border" size="sm" className="me-2" />
            Carregando...
          </div>
        ) : error ? (
          <div className={styles.errorBox}>{error} <button onClick={() => setRetry(v => v + 1)}>Tentar novamente</button></div>
        ) : data && data.restauranteId === restauranteId ? (
          <>
            <section className={styles.cardBox} aria-labelledby="cobertura-jornadas"><h2 id="cobertura-jornadas" className={styles.sectionTitle}>Cobertura de jornadas</h2>
              <p>Jornada livre continua disponível para registrar horas. Atribua uma jornada aplicável e intervalo válido para previsão, comparação e lembretes.</p>
              {coberturaErro ? <p role="alert">Consulta de cobertura indisponível. Tente novamente.</p> : cobertura ? <p>Data de referência: {cobertura.data} · Ativos: {cobertura.contagens.total} · Livres: {cobertura.contagens.livre} · Trabalho previsto: {cobertura.contagens.vigente} (destes, sem intervalo: {cobertura.contagens.semIntervalo}) · Futuras: {cobertura.contagens.futura} · Folgas: {cobertura.contagens.folga} · Ausências: {cobertura.contagens.ausencia} · Conflitos: {cobertura.contagens.conflito}</p> : <p>Consultando cobertura…</p>}
              <Link href="/admin/ponto#jornadas">Abrir Ponto e jornadas</Link>
            </section>
            <WidgetsPanel data={data} funcionariosEnabled={funcionariosEnabled} />
            <QuickActions funcionariosEnabled={funcionariosEnabled} />
            <ListsPanel listas={data.listas} />
          </>
        ) : null}
      </div>
    </div>
  );
}

// ─── Widgets ──────────────────────────────────────────────────────────────────

function WidgetsPanel({
  data,
  funcionariosEnabled,
}: {
  data: DashboardData;
  funcionariosEnabled: boolean;
}) {
  const widgets = useMemo(
    () => [
      { id: 'itens',         title: 'Itens',            value: data.items,            icon: FaBoxes,          color: 'widgetBlue',   link: '/admin/listas' },
      { id: 'areas',         title: 'Áreas',             value: data.areas,            icon: FaMapMarkerAlt,   color: 'widgetGreen',  link: '/admin/areas' },
      { id: 'listas',        title: 'Listas',            value: data.listas.length,    icon: FaList,           color: 'widgetYellow', link: '/admin/listas' },
      { id: 'listas-rapidas', title: 'Listas Rápidas',  value: data.listasRapidas,    icon: FaBolt,           color: 'widgetPurple', link: '/admin/listas-rapidas' },
      { id: 'submissoes',    title: 'Submissões',        value: data.submissoes,       icon: FaClipboardCheck, color: 'widgetOrange', link: '/admin/submissoes' },
      { id: 'checklists',    title: 'Checklist de Compras', value: data.checklists,    icon: FaTasks,          color: 'widgetTeal',   link: '/admin/checklists' },
      ...(funcionariosEnabled
        ? [{ id: 'usuarios', title: 'Usuários', value: data.usuarios, icon: FaUsers, color: 'widgetRed', link: '/admin/gerenciar-usuarios' }]
        : []),
    ],
    [data, funcionariosEnabled],
  );

  return (
    <div className={styles.widgetsGrid}>
      {widgets.map((widget) => {
        const Icon = widget.icon;
        return (
          <Link href={widget.link} key={widget.id} className={styles.widgetLinkCard}>
            <div className={`${styles.widgetCard} ${styles[widget.color]}`}>
              <div className={styles.widgetHeader}>
                <div className={styles.widgetIcon}>
                  <Icon />
                </div>
                <div>
                  <div className={styles.widgetLabel}>{widget.title}</div>
                  <div className={styles.widgetValue}>{widget.value}</div>
                </div>
              </div>
              <div className={styles.widgetFooter}>
                <span>Ver detalhes</span>
                <FaChartBar />
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

// ─── Quick Actions ────────────────────────────────────────────────────────────

function QuickActions({ funcionariosEnabled }: { funcionariosEnabled: boolean }) {
  return (
    <div className={styles.quickActionsSection}>
      <h2 className={styles.sectionTitle}>Ações rápidas</h2>
      <div className={styles.actionsGrid}>
        <Link href="/admin/listas" className={styles.actionButton}>
          <FaShoppingCart className={styles.actionIcon} /> Listas de Compras
        </Link>
        <Link href="/admin/listas-rapidas" className={styles.actionButton}>
          <FaBolt className={styles.actionIcon} /> Listas Rápidas
        </Link>
        <Link href="/admin/submissoes" className={styles.actionButton}>
          <FaClipboardCheck className={styles.actionIcon} /> Submissões
        </Link>
        <Link href="/admin/areas" className={styles.actionButton}>
          <FaMapMarkerAlt className={styles.actionIcon} /> Áreas
        </Link>
        <Link href="/admin/listas" className={styles.actionButton}>
          <FaBoxes className={styles.actionIcon} /> Itens
        </Link>
        {funcionariosEnabled && (
          <Link href="/admin/gerenciar-usuarios" className={styles.actionButton}>
            <FaUsersCog className={styles.actionIcon} /> Usuários
          </Link>
        )}
        <Link href="/admin/checklists" className={styles.actionButton}>
          <FaTasks className={styles.actionIcon} /> Checklists
        </Link>

      </div>
    </div>
  );
}

// ─── Lists Panel ──────────────────────────────────────────────────────────────

function ListsPanel({ listas }: { listas: Lista[] }) {
  // Reutiliza os dados já carregados — sem segunda chamada de API
  const recentes = useMemo(
    () => listas.slice(0, 5),
    [listas],
  );

  return (
    <div className={styles.cardBox}>
      <div className={styles.cardHeader}>
        <h2 className={styles.sectionTitle}>Listas recentes</h2>
        <Link href="/admin/listas" className={styles.cardLink}>
          Ver todas
        </Link>
      </div>
      <div className={styles.tableWrapper}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Nome</th>
              <th>ID</th>
            </tr>
          </thead>
          <tbody>
            {recentes.map((lista) => (
              <tr key={lista.id}>
                <td>
                  <Link href={`/admin/listas/${lista.id}`} className={styles.tableLink}>
                    {lista.nome}
                  </Link>
                </td>
                <td>#{lista.id}</td>
              </tr>
            ))}
            {recentes.length === 0 && (
              <tr>
                <td colSpan={2} className={styles.emptyCell}>
                  Nenhuma lista criada
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
