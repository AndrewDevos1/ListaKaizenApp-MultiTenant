'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Table, Alert, Spinner, Badge } from 'react-bootstrap';
import api, { getApiErrorMessage } from '@/lib/api';
import styles from '@/app/admin/listas/[id]/ListaDetail.module.css';
import { FaClipboardList } from 'react-icons/fa';

type StatusSubmissao = 'PENDENTE' | 'APROVADO' | 'REJEITADO' | 'PARCIAL' | 'ARQUIVADO' | 'CANCELADO' | 'CONCLUIDO_SEM_COMPRA';
type StatusPedido = 'PENDENTE' | 'APROVADO' | 'REJEITADO';

interface Pedido {
  id: number;
  status: StatusPedido;
  qtdSolicitada: number;
  item: { id: number; nome: string; unidadeMedida: string };
}

interface SubmissaoDetail {
  id: number;
  status: StatusSubmissao;
  criadoEm: string;
  canceladaEm?: string | null;
  motivoCancelamento?: string | null;
  lista: { id: number; nome: string };
  pedidos: Pedido[];
  comprovanteSemCompra?: { id: number; criadoEm: string; snapshot: unknown } | null;
  recebimento?: {
    id: number;
    confirmadoEm?: string | null;
    confirmadoAdminEm?: string | null;
    confirmadoPor?: { nome: string } | null;
    confirmadoAdmin?: { nome: string } | null;
  } | null;
}

const STATUS_SUB_VARIANT: Record<StatusSubmissao, string> = {
  PENDENTE: 'warning',
  APROVADO: 'success',
  REJEITADO: 'danger',
  PARCIAL: 'info',
  ARQUIVADO: 'secondary',
  CANCELADO: 'secondary',
  CONCLUIDO_SEM_COMPRA: 'success',
};

const STATUS_PED_VARIANT: Record<StatusPedido, string> = {
  PENDENTE: 'warning',
  APROVADO: 'success',
  REJEITADO: 'danger',
};

function podeConfirmarRecebimento(status: StatusSubmissao) {
  return status === 'APROVADO' || status === 'PARCIAL';
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function CollaboratorSubmissaoDetailPage() {
  const params = useParams();
  const submissaoId = params.id as string;

  const [submissao, setSubmissao] = useState<SubmissaoDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cancelando, setCancelando] = useState(false);

  const fetchSubmissao = useCallback(async () => {
    try {
      const { data } = await api.get(`/v1/collaborator/submissoes/${submissaoId}`);
      setSubmissao(data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Erro ao carregar submissão'));
    } finally {
      setLoading(false);
    }
  }, [submissaoId]);

  const cancelar = async () => {
    if (!submissao || !window.confirm('Cancelar esta submissão?')) return;
    const motivo = window.prompt('Motivo do cancelamento (opcional):') ?? undefined;
    setCancelando(true); setError('');
    try { await api.post(`/v1/collaborator/submissoes/${submissao.id}/cancelar`, { motivo }); await fetchSubmissao(); }
    catch (err) { setError(getApiErrorMessage(err, 'Erro ao cancelar submissão')); }
    finally { setCancelando(false); }
  };

  useEffect(() => {
    fetchSubmissao();
  }, [fetchSubmissao]);

  if (loading) {
    return (
      <div className="text-center py-5">
        <Spinner animation="border" />
      </div>
    );
  }

  if (!submissao) {
    return <Alert variant="danger">Submissão não encontrada</Alert>;
  }

  return (
    <div className={styles.pageWrapper}>
      <div className={styles.pageContainer}>
        <Link href="/collaborator/submissoes" className={styles.backButton}>
          ← Voltar para Minhas Submissões
        </Link>

        {/* Cabeçalho */}
        <div className={styles.header}>
          <div className={styles.headerInfo}>
            <h1 className={styles.listTitle} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <FaClipboardList />
              {submissao.lista.nome}
            </h1>
            <div className={styles.listMeta}>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>Data:</span>
                {formatDate(submissao.criadoEm)}
              </div>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>Status:</span>
                <Badge
                  bg={STATUS_SUB_VARIANT[submissao.status] ?? 'secondary'}
                  style={{ fontSize: '0.95rem' }}
                >
                  {submissao.status}
                </Badge>
              </div>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>Pedidos:</span>
                {submissao.pedidos.length}
              </div>
            </div>
          </div>
        </div>

        {error && <Alert variant="danger" dismissible onClose={() => setError('')}>{error}</Alert>}

        {submissao.status === 'PENDENTE' && (
          <button type="button" className="btn btn-sm btn-outline-danger mb-3" disabled={cancelando} onClick={cancelar}>
            {cancelando ? 'Cancelando...' : 'Cancelar submissão'}
          </button>
        )}

        {submissao.status === 'CANCELADO' && (
          <Alert variant="secondary">
            Cancelada{submissao.canceladaEm ? ` em ${formatDate(submissao.canceladaEm)}` : ''}
            {submissao.motivoCancelamento ? `: ${submissao.motivoCancelamento}` : '.'}
          </Alert>
        )}

        {submissao.status === 'CONCLUIDO_SEM_COMPRA' && (
          <Alert variant="success">
            Contagem concluída sem compra. Comprovante #{submissao.comprovanteSemCompra?.id ?? '—'} em {submissao.comprovanteSemCompra ? formatDate(submissao.comprovanteSemCompra.criadoEm) : '—'}.
          </Alert>
        )}

        {podeConfirmarRecebimento(submissao.status) && !submissao.recebimento && (
          <div className={styles.tableSection} style={{ padding: '1rem 2rem' }}>
            <div className={styles.actionButtons}>
              <Link
                href={`/collaborator/submissoes/${submissao.id}/recebimento`}
                className="btn btn-sm btn-success"
              >
                Confirmar Recebimento
              </Link>
            </div>
          </div>
        )}

        {submissao.recebimento && (
          <div className={styles.tableSection} style={{ padding: '1rem 2rem' }}>
            <div className={styles.actionButtons} style={{ alignItems: 'center' }}>
              <Badge bg="success">Recebimento confirmado</Badge>
              {submissao.recebimento.confirmadoEm && (
                <span className={styles.cellMuted}>
                  por {submissao.recebimento.confirmadoPor?.nome ?? 'colaborador'} em{' '}
                  {formatDate(submissao.recebimento.confirmadoEm)}
                </span>
              )}
              {submissao.recebimento.confirmadoAdminEm && (
                <span className={styles.cellMuted}>
                  · validado por {submissao.recebimento.confirmadoAdmin?.nome ?? 'admin'} em{' '}
                  {formatDate(submissao.recebimento.confirmadoAdminEm)}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Tabela de pedidos — somente leitura */}
        <div className={styles.tableSection}>
          <h2 className={styles.sectionTitle}>Itens Solicitados</h2>
          <div className={styles.tableWrapper}>
            <Table striped bordered hover responsive className={styles.table}>
              <thead>
                <tr className={styles.tableHeader}>
                  <th className={styles.tableHeaderCell}>Item</th>
                  <th className={styles.tableHeaderCell}>Unidade</th>
                  <th className={styles.tableHeaderCell}>Qtd Solicitada</th>
                  <th className={styles.tableHeaderCell}>Status do Pedido</th>
                </tr>
              </thead>
              <tbody>
                {submissao.pedidos.map((pedido) => (
                  <tr key={pedido.id} className={styles.tableRow}>
                    <td className={`${styles.tableCell} ${styles.cellBold}`}>
                      {pedido.item.nome}
                    </td>
                    <td className={styles.tableCell}>{pedido.item.unidadeMedida}</td>
                    <td className={styles.tableCell}>{pedido.qtdSolicitada}</td>
                    <td className={styles.tableCell}>
                      <Badge bg={STATUS_PED_VARIANT[pedido.status] ?? 'secondary'}>
                        {pedido.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
                {submissao.pedidos.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center text-muted py-4">
                      Nenhum pedido nesta submissão
                    </td>
                  </tr>
                )}
              </tbody>
            </Table>
          </div>
        </div>
      </div>
    </div>
  );
}
