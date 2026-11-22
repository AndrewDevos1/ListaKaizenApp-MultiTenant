'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Badge, Button, Form, Modal, Spinner, Table } from 'react-bootstrap';
import api from '@/lib/api';
import FornecedorForm, {
  FORM_VAZIO, FornecedorApi, FornecedorFormValue, ListaOpcao, mensagemErro, paraForm,
} from './FornecedorForm';

interface LinhaPreview {
  linha: number;
  acao: 'NOVO' | 'IGNORAR' | 'INVALIDO';
  nome?: string;
  contato?: string;
  meioEnvio?: string;
  motivo?: string;
  erros: string[];
}
interface Preview {
  token: string;
  resumo: { total: number; novos: number; ignorados: number; invalidos: number };
  linhas: LinhaPreview[];
}

const BASE = '/v1/admin/fornecedores';

export default function FornecedoresPage() {
  const [itens, setItens] = useState<FornecedorApi[]>([]);
  const [listas, setListas] = useState<ListaOpcao[]>([]);
  const [filtro, setFiltro] = useState('ativos');
  const [busca, setBusca] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ id?: number; f: FornecedorFormValue } | null>(null);
  const [imp, setImp] = useState<{ nomeArquivo: string; conteudo: string; preview?: Preview } | null>(null);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const [f, l] = await Promise.all([
        api.get<FornecedorApi[]>(BASE, { params: filtro === 'todos' ? {} : { ativo: filtro === 'ativos' } }),
        api.get<ListaOpcao[]>(`${BASE}/listas-disponiveis`),
      ]);
      setItens(f.data);
      setListas(l.data);
      setError('');
    } catch (e) {
      setError(mensagemErro(e));
    } finally {
      setLoading(false);
    }
  }, [filtro]);
  useEffect(() => { void carregar(); }, [carregar]);

  const visiveis = itens.filter((f) => !busca.trim() || f.nome.toLowerCase().includes(busca.trim().toLowerCase()));

  const salvar = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      if (edit.id) await api.put(`${BASE}/${edit.id}`, edit.f);
      else await api.post(BASE, edit.f);
      setEdit(null);
      setOk('Fornecedor salvo');
      await carregar();
    } catch (e) {
      setError(mensagemErro(e));
    } finally {
      setBusy(false);
    }
  };

  const exportar = async () => {
    try {
      const { data } = await api.get<Blob>(`${BASE}/exportar-csv`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'fornecedores.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(mensagemErro(e));
    }
  };

  const lerArquivo = async (file?: File) => {
    if (!file) return;
    setImp({ nomeArquivo: file.name, conteudo: await file.text() });
  };

  const previa = async () => {
    if (!imp) return;
    setBusy(true);
    try {
      const { data } = await api.post<Preview>(`${BASE}/importacao/preview`, { conteudo: imp.conteudo });
      setImp({ ...imp, preview: data });
      setError('');
    } catch (e) {
      setError(mensagemErro(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmar = async () => {
    if (!imp?.preview) return;
    setBusy(true);
    try {
      const { data } = await api.post<{ aceitos: number; invalidos: number; ignorados: number; repetida: boolean }>(
        `${BASE}/importacao/confirmar`, { token: imp.preview.token },
      );
      setImp(null);
      setOk(`Importação concluída: ${data.aceitos} aceitos, ${data.invalidos} inválidos, ${data.ignorados} ignorados${data.repetida ? ' (já confirmada antes)' : ''}`);
      await carregar();
    } catch (e) {
      setError(mensagemErro(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: '1.5rem' }}>
      <h1 className="h3 mb-3">Fornecedores</h1>
      {error && <Alert variant="danger" dismissible onClose={() => setError('')}>{error}</Alert>}
      {ok && <Alert variant="success" dismissible onClose={() => setOk('')}>{ok}</Alert>}
      <div className="d-flex gap-2 flex-wrap mb-3">
        <Form.Control style={{ maxWidth: 260 }} placeholder="Buscar por nome" aria-label="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <Form.Select style={{ maxWidth: 160 }} aria-label="Situação" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="ativos">Ativos</option>
          <option value="inativos">Inativos</option>
          <option value="todos">Todos</option>
        </Form.Select>
        <Button onClick={() => setEdit({ f: FORM_VAZIO })}>Novo fornecedor</Button>
        <Button variant="outline-primary" onClick={() => setImp({ nomeArquivo: '', conteudo: '' })}>Importar CSV</Button>
        <Button variant="outline-secondary" onClick={exportar}>Exportar CSV</Button>
      </div>

      {loading ? <Spinner animation="border" /> : (
        <Table responsive hover size="sm">
          <thead><tr><th>Nome</th><th>Contato</th><th>Meio de envio</th><th>Responsável</th><th>Listas</th><th>Situação</th><th /></tr></thead>
          <tbody>
            {visiveis.map((f) => (
              <tr key={f.id}>
                <td><Link href={`/admin/fornecedores/${f.id}`}>{f.nome}</Link></td>
                <td>{f.contato ?? '—'}</td>
                <td>{f.meioEnvio ?? '—'}</td>
                <td>{f.responsavel ?? '—'}</td>
                <td>{f.listas.length ? f.listas.map((l) => l.nome).join(', ') : '—'}</td>
                <td><Badge bg={f.ativo ? 'success' : 'secondary'}>{f.ativo ? 'Ativo' : 'Inativo'}</Badge></td>
                <td className="text-nowrap">
                  <Button size="sm" variant="outline-secondary" onClick={() => setEdit({ id: f.id, f: paraForm(f) })}>Editar</Button>
                </td>
              </tr>
            ))}
            {!visiveis.length && <tr><td colSpan={7} className="text-center text-muted">Nenhum fornecedor</td></tr>}
          </tbody>
        </Table>
      )}

      <Modal show={!!edit} onHide={() => setEdit(null)}>
        <Modal.Header closeButton><Modal.Title>{edit?.id ? 'Editar fornecedor' : 'Novo fornecedor'}</Modal.Title></Modal.Header>
        <Modal.Body>
          {edit && <FornecedorForm idPrefix="forn" value={edit.f} listas={listas} onChange={(f) => setEdit({ ...edit, f })} />}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setEdit(null)}>Cancelar</Button>
          <Button disabled={busy || !edit?.f.nome.trim()} onClick={salvar}>Salvar</Button>
        </Modal.Footer>
      </Modal>

      <Modal show={!!imp} onHide={() => setImp(null)} size="lg">
        <Modal.Header closeButton><Modal.Title>Importar fornecedores</Modal.Title></Modal.Header>
        <Modal.Body>
          {imp && <>
            <p className="small text-muted">
              Arquivo CSV (RFC 4180, separado por vírgula) com cabeçalho exato: <code>Nome,Contato,Meio de Envio</code>, opcionalmente
              seguido de <code>Responsável</code> e <code>Observação</code>. Fornecedores já cadastrados (mesmo nome) são ignorados, nunca alterados.
            </p>
            <Form.Control type="file" accept=".csv,text/csv" aria-label="Arquivo CSV" onChange={(e) => lerArquivo((e.target as HTMLInputElement).files?.[0])} />
            {imp.nomeArquivo && <small className="text-muted">{imp.nomeArquivo}</small>}
            {imp.preview && <div className="mt-3">
              <p>
                <Badge bg="success">{imp.preview.resumo.novos} novos</Badge>{' '}
                <Badge bg="secondary">{imp.preview.resumo.ignorados} ignorados</Badge>{' '}
                <Badge bg="danger">{imp.preview.resumo.invalidos} inválidos</Badge>
              </p>
              <Table size="sm" responsive>
                <thead><tr><th>Linha</th><th>Ação</th><th>Nome</th><th>Contato</th><th>Meio de envio</th><th>Obs.</th></tr></thead>
                <tbody>
                  {imp.preview.linhas.map((l) => (
                    <tr key={l.linha}>
                      <td>{l.linha}</td><td>{l.acao}</td><td>{l.nome ?? ''}</td><td>{l.contato ?? ''}</td><td>{l.meioEnvio ?? ''}</td>
                      <td>{l.motivo ?? l.erros.join('; ')}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <small className="text-muted">Somente linhas &quot;NOVO&quot; serão gravadas. Inválidas e ignoradas não alteram o cadastro.</small>
            </div>}
          </>}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setImp(null)}>Cancelar</Button>
          <Button variant="outline-primary" disabled={busy || !imp?.conteudo} onClick={previa}>Pré-visualizar</Button>
          <Button disabled={busy || !imp?.preview || imp.preview.resumo.novos === 0} onClick={confirmar}>Confirmar importação</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
