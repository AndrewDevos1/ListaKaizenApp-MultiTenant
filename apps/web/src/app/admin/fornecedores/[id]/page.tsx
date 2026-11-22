'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Alert, Badge, Button, Modal, Spinner } from 'react-bootstrap';
import Link from 'next/link';
import api from '@/lib/api';
import { useCatalogoHabilitado } from '@/lib/useCatalogoHabilitado';
import FornecedorForm, { FornecedorApi, FornecedorFormValue, ListaOpcao, mensagemErro, paraForm } from '../FornecedorForm';
import styles from './FornecedorDetail.module.css';

const BASE = '/v1/admin/fornecedores';

export default function FornecedorDetailPage() {
  const catalogoEnabled = useCatalogoHabilitado() === 'enabled';
  const params = useParams();
  const fornecedorId = params.id as string;

  const [fornecedor, setFornecedor] = useState<FornecedorApi | null>(null);
  const [listas, setListas] = useState<ListaOpcao[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<FornecedorFormValue | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [f, l] = await Promise.all([
        api.get<FornecedorApi>(`${BASE}/${fornecedorId}`),
        api.get<ListaOpcao[]>(`${BASE}/listas-disponiveis`),
      ]);
      setFornecedor(f.data);
      setListas(l.data);
      setError('');
    } catch {
      setError('Erro ao carregar fornecedor');
    } finally {
      setLoading(false);
    }
  }, [fornecedorId]);
  useEffect(() => { void carregar(); }, [carregar]);

  const salvar = async (corpo: Partial<FornecedorFormValue> & { ativo?: boolean }, mensagem: string) => {
    setBusy(true);
    try {
      const { data } = await api.put<FornecedorApi>(`${BASE}/${fornecedorId}`, corpo);
      setFornecedor(data);
      setEdit(null);
      setOk(mensagem);
      setError('');
    } catch (e) {
      setError(mensagemErro(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="text-center py-5">
        <Spinner animation="border" />
      </div>
    );
  }

  if (!fornecedor) {
    return (
      <div style={{ padding: '2rem' }}>
        <Alert variant="danger">{error || 'Fornecedor não encontrado'}</Alert>
        <Link href="/admin/fornecedores" className={styles.backButton}>
          ← Voltar para Fornecedores
        </Link>
      </div>
    );
  }

  const itens = fornecedor.itens ?? [];
  const campos: [string, string | null][] = [
    ['CNPJ', fornecedor.cnpj],
    ['Telefone', fornecedor.telefone],
    ['E-mail', fornecedor.email],
    ['Contato', fornecedor.contato],
    ['Meio de envio', fornecedor.meioEnvio],
    ['Responsável', fornecedor.responsavel],
    ['Observação', fornecedor.observacao],
  ];

  return (
    <div className={styles.pageWrapper}>
      <div className={styles.pageContainer}>
        <Link href="/admin/fornecedores" className={styles.backButton}>
          ← Voltar para Fornecedores
        </Link>

        {error && <Alert variant="danger" dismissible onClose={() => setError('')}>{error}</Alert>}
        {ok && <Alert variant="success" dismissible onClose={() => setOk('')}>{ok}</Alert>}

        <div className={styles.header}>
          <h1 className={styles.headerTitle}>Fornecedor: {fornecedor.nome}</h1>
          <Badge bg={fornecedor.ativo ? 'success' : 'secondary'} style={{ fontSize: '0.9rem' }}>
            {fornecedor.ativo ? 'Ativo' : 'Inativo'}
          </Badge>
        </div>

        <div className="d-flex gap-2 mb-3">
          <Button onClick={() => setEdit(paraForm(fornecedor))}>Editar</Button>
          <Button
            variant={fornecedor.ativo ? 'outline-danger' : 'outline-success'}
            disabled={busy}
            onClick={() => salvar({ ativo: !fornecedor.ativo }, fornecedor.ativo ? 'Fornecedor inativado' : 'Fornecedor reativado')}
          >
            {fornecedor.ativo ? 'Inativar' : 'Reativar'}
          </Button>
        </div>

        <div className={styles.infoCard}>
          <div className={styles.infoGrid}>
            {campos.map(([rotulo, valor]) => (
              <div className={styles.infoItem} key={rotulo}>
                <span className={styles.infoLabel}>{rotulo}</span>
                <span className={valor ? styles.infoValue : styles.infoMuted} style={{ whiteSpace: 'pre-wrap' }}>
                  {valor ?? 'Não informado'}
                </span>
              </div>
            ))}
            <div className={styles.infoItem}>
              <span className={styles.infoLabel}>Status</span>
              <span className={styles.infoValue}>
                <Badge bg={fornecedor.ativo ? 'success' : 'secondary'}>
                  {fornecedor.ativo ? 'Ativo' : 'Inativo'}
                </Badge>
              </span>
            </div>
            <div className={styles.infoItem}>
              <span className={styles.infoLabel}>Listas associadas</span>
              <span className={fornecedor.listas.length ? styles.infoValue : styles.infoMuted}>
                {fornecedor.listas.length
                  ? fornecedor.listas.map((l) => <Badge bg="info" className="me-1" key={l.id}>{l.nome}</Badge>)
                  : 'Nenhuma lista associada'}
              </span>
            </div>
          </div>
        </div>

        {catalogoEnabled && <div style={{ margin: '1rem 0' }}>
          <Link href={`/admin/fornecedores/${fornecedor.id}/catalogo`} className="btn btn-primary">
            Gerenciar catálogo e importar itens
          </Link>
        </div>}

        <div className={styles.tableSection}>
          <h2 className={styles.sectionTitle}>
            Itens Vinculados ({itens.length})
          </h2>
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr className={styles.tableHeader}>
                  <th className={styles.tableHeaderCell}>Nome</th>
                  <th className={styles.tableHeaderCell}>Unidade de Medida</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((item) => (
                  <tr key={item.id} className={styles.tableRow}>
                    <td className={styles.tableCell}>{item.nome}</td>
                    <td className={styles.tableCell}>{item.unidadeMedida}</td>
                  </tr>
                ))}
                {itens.length === 0 && (
                  <tr>
                    <td colSpan={2} className={`${styles.tableCell} ${styles.emptyState}`}>
                      Nenhum item vinculado a este fornecedor
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Modal show={!!edit} onHide={() => setEdit(null)}>
        <Modal.Header closeButton><Modal.Title>Editar fornecedor</Modal.Title></Modal.Header>
        <Modal.Body>
          {edit && <FornecedorForm idPrefix="det" value={edit} listas={listas} onChange={setEdit} />}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setEdit(null)}>Cancelar</Button>
          <Button disabled={busy || !edit?.nome.trim()} onClick={() => edit && salvar(edit, 'Fornecedor salvo')}>Salvar</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
