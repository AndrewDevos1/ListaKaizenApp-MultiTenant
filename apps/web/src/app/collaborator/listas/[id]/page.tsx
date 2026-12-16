'use client';

import { useAuth } from '@/contexts/AuthContext';
import { useSessaoCatalogo } from '@/lib/useSessaoCatalogo';
import { useTenantHref } from '@/lib/useTenantHref';

import { useEffect, useState, useMemo, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Alert,
  Spinner,
  Table,
  Button,
  Modal,
} from 'react-bootstrap';
import api, { getApiErrorMessage } from '@/lib/api';
import styles from './EstoqueLista.module.css';

// ─── Interfaces ───────────────────────────────────────────────────────────────

interface ItemRef {
  id: number;
  quantidadeMinima: number;
  quantidadeAtual: number;
  usaThreshold: boolean;
  qtdFardo: number | null;
  item: { id: number; nome: string; unidadeMedida: string };
}

interface ListaDetail {
  id: number;
  nome: string;
  itensRef: ItemRef[];
}

type RascunhoMap = Record<number, number>;
type SortField = 'nome' | 'unidade' | 'qtdMin' | 'qtdAtual' | 'pedido';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function calcPedido(ref: ItemRef, qtdAtual: number): number {
  if (qtdAtual >= ref.quantidadeMinima) return 0;
  if (ref.usaThreshold && ref.qtdFardo) return ref.qtdFardo;
  return Math.max(0, ref.quantidadeMinima - qtdAtual);
}

function parseQtd(raw: string): number | null {
  const s = raw.replace(',', '.').trim();
  if (/^[\d\s+\-*/. ]+$/.test(s)) {
    try {
       
      const result = Function('"use strict"; return (' + s + ')')();
      if (typeof result === 'number' && isFinite(result) && result >= 0)
        return result;
    } catch {
      /* inválido */
    }
  }
  const n = parseFloat(s);
  return !isNaN(n) && n >= 0 ? n : null;
}

function normalizeStr(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function CollaboratorListaDetailPage() {
  const tenantHref = useTenantHref();
  const { user, loading: authLoading } = useAuth();
  useSessaoCatalogo(user);
  const params = useParams();
  const router = useRouter();
  const listaId = params.id as string;

  const [lista, setLista] = useState<ListaDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Qtd editável por itemRefId
  const [qtdMap, setQtdMap] = useState<RascunhoMap>({});
  const [qtdRaw, setQtdRaw] = useState<Record<number, string>>({});

  // Baseline para calcular badge "Alterados"
  const [baseline, setBaseline] = useState<Record<number, number>>({});

  // Filtro e ordenação
  const [filterNome, setFilterNome] = useState('');
  const [sortField, setSortField] = useState<SortField>('nome');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Modais
  const [showSuccess, setShowSuccess] = useState(false);
  const [concluidaSemCompra, setConcluidaSemCompra] = useState(false);
  const [countdown, setCountdown] = useState(5);

  const owner = user && !user.impersonating && user.restauranteId ? `${user.id}:${user.restauranteId}:${listaId}` : null;
  const RASCUNHO_KEY = owner ? `contagem:${owner}` : null;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const dirty = useRef(false);
  const [conflicts, setConflicts] = useState<Record<number, number>>({});
  const hasConflict = Object.keys(conflicts).length > 0;
  const userId = user?.id;
  const sending = useRef(false);
  const lastField = useRef<string | undefined>(undefined);
  const position = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (authLoading || !userId) return;
    let cancelled = false;
    setLoading(true);
    setLoadedKey(null);
    setLista(null);
    setConflicts({});
    dirty.current = false;
    setFilterNome('');
    lastField.current = undefined;
    position.current = undefined;
    api.get<ListaDetail>(`/v1/listas/${listaId}`).then(({ data }) => {
      if (cancelled) return;
      const numMap: RascunhoMap = {};
      const rawMap: Record<number, string> = {};
      const baseMap: RascunhoMap = {};
      const changed: Record<number, number> = {};
      let saved: { base?: RascunhoMap; raw?: Record<number, string>; filtro?: string; campo?: string; y?: number;
        ordem?: SortField; direcao?: 'asc' | 'desc' } | null = null;
      try {
        if (RASCUNHO_KEY) saved = JSON.parse(localStorage.getItem(RASCUNHO_KEY) ?? 'null');
      } catch { /* O estoque confirmado continua disponível. */ }
      for (const item of data.itensRef) {
        const id = item.id;
        const base = item.quantidadeAtual ?? 0;
        const raw = saved?.raw?.[id];
        rawMap[id] = typeof raw === 'string' ? raw : String(base);
        numMap[id] = parseQtd(rawMap[id]) ?? base;
        const old = saved?.base?.[id];
        if (raw !== undefined && old !== undefined && old !== base && numMap[id] !== base) changed[id] = base;
        baseMap[id] = changed[id] !== undefined ? old! : base;
      }
      if (saved) {
        dirty.current = true;
        setFilterNome(saved.filtro ?? '');
        setSortField(saved.ordem ?? 'nome');
        setSortDir(saved.direcao ?? 'asc');
        lastField.current = saved.campo;
        position.current = saved.y;
      }
      setConflicts(changed);
      setLista(data);
      setQtdMap(numMap);
      setQtdRaw(rawMap);
      setBaseline(baseMap);
      setLoadedKey(RASCUNHO_KEY);
    }).catch(err => {
      if (!cancelled) setError(getApiErrorMessage(err, 'Erro ao carregar lista'));
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [listaId, RASCUNHO_KEY, authLoading, userId]);

  useEffect(() => {
    if (!loadedKey || loading || position.current === undefined) return;
    if (lastField.current && /^\d+$/.test(lastField.current)) {
      document.querySelector<HTMLInputElement>(`[data-contagem="${lastField.current}"]`)?.focus({ preventScroll: true });
    }
    window.scrollTo(0, position.current);
    position.current = undefined;
  }, [loadedKey, loading]);

  useEffect(() => {
    if (!RASCUNHO_KEY || loadedKey !== RASCUNHO_KEY || !owner || showSuccess) return;
    const save = () => {
      if (!dirty.current) return;
      try {
        const raw = Object.fromEntries(Object.entries(qtdRaw).filter(([key, text]) =>
          text !== String(baseline[Number(key)]) || conflicts[Number(key)] !== undefined));
        localStorage.setItem(RASCUNHO_KEY, JSON.stringify({
          raw, base: baseline, filtro: filterNome, campo: lastField.current, y: window.scrollY, ordem: sortField, direcao: sortDir,
        }));
      } catch { setError('Não foi possível guardar o rascunho neste aparelho.'); }
    };
    const resume = () => {
      save();
      if (dirty.current) sessionStorage.setItem('retomar-lista', owner);
    };
    const timer = window.setTimeout(save, 400);
    window.addEventListener('kaizen-guardar', resume);
    window.addEventListener('pagehide', save);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('kaizen-guardar', resume);
      window.removeEventListener('pagehide', save);
    };
  }, [loadedKey, RASCUNHO_KEY, owner, qtdRaw, baseline, conflicts, filterNome, sortField, sortDir, showSuccess]);

  // ─── Input handler ────────────────────────────────────────────────────────

  const handleInput = (id: number, value: string) => {
    dirty.current = true;
    lastField.current = String(id);
    if (conflicts[id] !== undefined && parseQtd(value) !== null) {
      setBaseline(prev => ({ ...prev, [id]: conflicts[id] }));
      setConflicts(prev => { const next = { ...prev }; delete next[id]; return next; });
    }
    setQtdRaw((prev) => ({ ...prev, [id]: value }));
    const parsed = parseQtd(value);
    if (parsed !== null) {
      setQtdMap((prev) => ({ ...prev, [id]: parsed }));
    }
  };

  // Resolve expressão ao sair do campo (blur / Enter)
  const handleResolveExpr = (id: number, value: string) => {
    const parsed = parseQtd(value);
    if (parsed !== null && value !== String(parsed)) {
      setQtdRaw((prev) => ({ ...prev, [id]: String(parsed) }));
      setQtdMap((prev) => ({ ...prev, [id]: parsed }));
    }
  };

  // Android: keyup captura Enter corretamente
  const handleKeyUp = (
    e: React.KeyboardEvent<HTMLInputElement>,
    id: number,
  ) => {
    if (e.key !== 'Enter') return;
    handleResolveExpr(id, e.currentTarget.value);
    // Avança para próximo input
    const inputs = Array.from(
      document.querySelectorAll<HTMLInputElement>('[data-estoque-input="true"]'),
    );
    const idx = inputs.indexOf(e.currentTarget);
    inputs[idx + 1]?.focus();
  };

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    id: number,
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleResolveExpr(id, e.currentTarget.value);
      const inputs = Array.from(
        document.querySelectorAll<HTMLInputElement>(
          '[data-estoque-input="true"]',
        ),
      );
      const idx = inputs.indexOf(e.currentTarget);
      inputs[idx + 1]?.focus();
    }
  };

  // ─── Summary ──────────────────────────────────────────────────────────────

  const summary = useMemo(() => {
    if (!lista) return { total: 0, emFalta: 0, alterados: 0 };
    const total = lista.itensRef.length;
    const emFalta = lista.itensRef.filter(
      (ir) => calcPedido(ir, qtdMap[ir.id] ?? ir.quantidadeAtual) > 0,
    ).length;
    const alterados = lista.itensRef.filter(
      (ir) => (qtdMap[ir.id] ?? ir.quantidadeAtual) !== baseline[ir.id],
    ).length;
    return { total, emFalta, alterados };
  }, [lista, qtdMap, baseline]);

  // ─── Filtered + sorted itens ──────────────────────────────────────────────

  const displayedItens = useMemo(() => {
    if (!lista) return [];

    const filter = normalizeStr(filterNome);
    let itens = lista.itensRef.filter((ir) =>
      normalizeStr(ir.item.nome).includes(filter),
    );

    itens = [...itens].sort((a, b) => {
      let valA: string | number;
      let valB: string | number;

      switch (sortField) {
        case 'nome':
          valA = a.item.nome;
          valB = b.item.nome;
          break;
        case 'unidade':
          valA = a.item.unidadeMedida;
          valB = b.item.unidadeMedida;
          break;
        case 'qtdMin':
          valA = a.quantidadeMinima;
          valB = b.quantidadeMinima;
          break;
        case 'qtdAtual':
          valA = qtdMap[a.id] ?? a.quantidadeAtual;
          valB = qtdMap[b.id] ?? b.quantidadeAtual;
          break;
        case 'pedido':
          valA = calcPedido(a, qtdMap[a.id] ?? a.quantidadeAtual);
          valB = calcPedido(b, qtdMap[b.id] ?? b.quantidadeAtual);
          break;
        default:
          valA = a.item.nome;
          valB = b.item.nome;
      }

      if (typeof valA === 'string' && typeof valB === 'string') {
        const cmp = valA.localeCompare(valB, 'pt-BR', { sensitivity: 'base' });
        return sortDir === 'asc' ? cmp : -cmp;
      }
      const cmp = (valA as number) - (valB as number);
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return itens;
  }, [lista, filterNome, sortField, sortDir, qtdMap]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const sortIndicator = (field: SortField) => {
    if (sortField !== field) return null;
    return <span className="ms-1">{sortDir === 'asc' ? '▲' : '▼'}</span>;
  };

  // ─── Salvar rascunho ──────────────────────────────────────────────────────

  const handleSalvarRascunho = async () => {
    if (!lista || hasConflict || sending.current) return;
    try {
      const itens = lista.itensRef.map((ir) => ({
        itemRefId: ir.id,
        quantidadeAtual: qtdMap[ir.id] ?? ir.quantidadeAtual ?? 0,
        quantidadeEsperada: baseline[ir.id] ?? ir.quantidadeAtual ?? 0,
      }));
      await api.put(`/v1/collaborator/listas/${listaId}/estoque`, { itens });
      dirty.current = false;
      if (RASCUNHO_KEY) localStorage.removeItem(RASCUNHO_KEY);
      // Atualiza baseline após salvar
      const newBaseline: Record<number, number> = {};
      lista.itensRef.forEach((ir) => {
        newBaseline[ir.id] = qtdMap[ir.id] ?? ir.quantidadeAtual;
      });
      setBaseline(newBaseline);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Erro ao salvar rascunho'));
    }
  };

  // ─── Submeter ─────────────────────────────────────────────────────────────

  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const handleSubmeter = async () => {
    if (!lista || hasConflict || sending.current || showSuccess) return;
    sending.current = true;
    setError('');
    setSubmitting(true);
    try {
      const itens = lista.itensRef.map((ir) => ({
        itemRefId: ir.id,
        quantidadeAtual: qtdMap[ir.id] ?? ir.quantidadeAtual ?? 0,
      }));
      const semCompra = itens.every((item) => {
        const ref = lista.itensRef.find((ir) => ir.id === item.itemRefId)!;
        return calcPedido(ref, item.quantidadeAtual) === 0;
      });
      if (semCompra) {
        await api.post(`/v1/collaborator/listas/${listaId}/concluir-contagem`, { itens });
        setConcluidaSemCompra(true);
      } else {
        await api.put(`/v1/collaborator/listas/${listaId}/estoque`, {
          itens: itens.map((item) => ({ ...item, quantidadeEsperada: baseline[item.itemRefId] ?? item.quantidadeAtual })),
        });
        await api.post(`/v1/collaborator/listas/${listaId}/submeter`);
        setConcluidaSemCompra(false);
      }

      dirty.current = false;
      if (RASCUNHO_KEY) localStorage.removeItem(RASCUNHO_KEY);

      setCountdown(5);
      setShowSuccess(true);

      countdownRef.current = setInterval(() => {
        setCountdown((c) => {
          if (c <= 1) {
            clearInterval(countdownRef.current!);
            router.push(tenantHref('/collaborator/submissoes'));
            return 0;
          }
          return c - 1;
        });
      }, 1000);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Erro ao submeter lista'));
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  };

  // ─── Render ───────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="text-center py-5">
        <Spinner animation="border" />
      </div>
    );
  }

  if (!lista) {
    return <Alert variant="danger">Lista não encontrada</Alert>;
  }

  return (
    <div className={styles.pageWrapper}>
      <div className={styles.pageContainer}>

        {/* ── Modal Sucesso ── */}
        <Modal show={showSuccess} backdrop="static" keyboard={false} centered>
          <Modal.Body className="text-center py-4">
            <div className={styles.successIcon}>✓</div>
            <h5 className="mb-2">{concluidaSemCompra ? 'Contagem concluída!' : 'Lista submetida!'}</h5>
            <p className="mb-1">{concluidaSemCompra ? 'Concluída sem compra. Comprovante registrado.' : 'Pedidos criados com sucesso.'}</p>
            <p className="text-muted small">
              Redirecionando em <strong>{countdown}</strong>...
            </p>
            <Spinner animation="border" size="sm" className="mt-2" />
          </Modal.Body>
        </Modal>

        {/* ── Header ── */}
        <div className={styles.header}>
          <Link href={tenantHref("/collaborator/listas")} className={styles.backLink}>
            ← Voltar para Minhas Listas
          </Link>
          <div className={styles.headerTop}>
            <div>
              <h1 className={styles.title}>🛒 Preenchimento: {lista.nome}</h1>
              <p className={styles.subtitle}>
                Atualize as quantidades atuais e clique em &quot;Submeter Lista&quot;
              </p>
            </div>
          </div>
        </div>

        {/* ── Alertas ── */}
        {hasConflict && <Alert variant="warning" role="alert">
          O estoque mudou enquanto você estava fora. Confira e digite novamente a quantidade dos itens sinalizados.
        </Alert>}
        {error && (
          <Alert variant="danger" dismissible onClose={() => setError('')}>
            {error}
          </Alert>
        )}

        {/* ── Summary Bar ── */}
        <div className={styles.summaryBar}>
          <span className={styles.badgeEmFalta}>
            🔴 Em Falta: {summary.emFalta}
          </span>
          <span className={styles.badgeAlterados}>
            🟡 Alterados: {summary.alterados}
          </span>
          <span className={styles.badgeTotal}>
            🔵 Total: {summary.total}
          </span>
        </div>

        {/* ── Busca ── */}
        <input
          type="search"
          placeholder="🔍 Buscar item..."
          value={filterNome}
          onChange={(e) => setFilterNome(e.target.value)}
          className={styles.searchBar}
        />

        {/* ── Tabela ── */}
        <div className={styles.tableWrapper}>
          <Table bordered hover responsive style={{ marginBottom: 0 }}>
            <thead>
              <tr>
                <th
                  className={styles.th}
                  onClick={() => handleSort('nome')}
                >
                  Item {sortIndicator('nome')}
                </th>
                <th
                  className={styles.th}
                  onClick={() => handleSort('unidade')}
                  style={{ width: 80, textAlign: 'center' }}
                >
                  Un. {sortIndicator('unidade')}
                </th>
                <th
                  className={styles.th}
                  onClick={() => handleSort('qtdMin')}
                  style={{ width: 100, textAlign: 'center' }}
                >
                  Qtd. Mín. {sortIndicator('qtdMin')}
                </th>
                <th
                  className={styles.th}
                  onClick={() => handleSort('qtdAtual')}
                  style={{ width: 130, textAlign: 'center' }}
                >
                  Qtd. Atual {sortIndicator('qtdAtual')}
                </th>
                <th
                  className={styles.th}
                  onClick={() => handleSort('pedido')}
                  style={{ width: 90, textAlign: 'center' }}
                >
                  Pedido {sortIndicator('pedido')}
                </th>
              </tr>
            </thead>
            <tbody>
              {displayedItens.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center text-muted py-4">
                    {filterNome
                      ? 'Nenhum item encontrado para essa busca.'
                      : 'Nenhum item na lista.'}
                  </td>
                </tr>
              )}
              {displayedItens.map((ir) => {
                const qtdAtual = qtdMap[ir.id] ?? ir.quantidadeAtual;
                const pedido = calcPedido(ir, qtdAtual);
                const alterado =
                  qtdAtual !== baseline[ir.id];
                const zerado = qtdAtual === 0 && ir.quantidadeMinima > 0;
                const baixo = !zerado && qtdAtual < ir.quantidadeMinima;

                const rowClass = alterado
                  ? styles.rowAlterado
                  : zerado
                  ? styles.rowZerado
                  : baixo
                  ? styles.rowBaixo
                  : '';

                const inputClass = `${styles.qtdInput} ${
                  zerado
                    ? styles.qtdInputZerado
                    : baixo
                    ? styles.qtdInputBaixo
                    : ''
                }`;

                return (
                  <tr key={ir.id} className={rowClass}>
                    <td className={styles.td}>
                      <strong>{ir.item.nome}</strong>
                    </td>
                    <td className={styles.td} style={{ textAlign: 'center' }}>
                      {ir.item.unidadeMedida}
                    </td>
                    <td className={styles.td} style={{ textAlign: 'center' }}>
                      {ir.quantidadeMinima}
                    </td>
                    <td className={styles.td} style={{ textAlign: 'center' }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={inputClass}
                        value={qtdRaw[ir.id] ?? String(qtdAtual)}
                        onChange={(e) => handleInput(ir.id, e.target.value)}
                        onKeyDown={(e) => handleKeyDown(e, ir.id)}
                        onKeyUp={(e) => handleKeyUp(e, ir.id)}
                        onBlur={(e) =>
                          handleResolveExpr(ir.id, e.target.value)
                        }
                        aria-invalid={conflicts[ir.id] !== undefined}
                        data-contagem={ir.id}
                        data-estoque-input="true"
                      />
                      {conflicts[ir.id] !== undefined && <small className="d-block text-danger">
                        Estoque atualizado para {conflicts[ir.id]}. Digite novamente.
                      </small>}
                    </td>
                    <td className={styles.td} style={{ textAlign: 'center' }}>
                      {pedido > 0 ? (
                        <span className={styles.badgePedido}>{pedido}</span>
                      ) : (
                        <span className={styles.badgeOk}>OK</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>

        {/* ── Footer Actions ── */}
        <div className={styles.footerActions}>
          <Button
            variant="outline-secondary"
            onClick={handleSalvarRascunho}
            disabled={submitting || hasConflict}
          >
            Salvar Rascunho
          </Button>
          <Button
            variant="success"
            onClick={handleSubmeter}
            disabled={submitting || hasConflict}
          >
            {submitting ? (
              <><Spinner animation="border" size="sm" /> Submetendo...</>
            ) : (
              'Submeter Lista'
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
