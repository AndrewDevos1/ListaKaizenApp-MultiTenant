'use client';

import { useEffect, useId, useState } from 'react';
import { Alert, Button, Form, Spinner } from 'react-bootstrap';
import api, { getApiErrorMessage } from '@/lib/api';
import {
  CatalogoListaItem, SelecaoCatalogo, MAX_SELECAO_CATALOGO,
  quantidadeCatalogoValida, precoCatalogo,
} from '@/lib/catalogo-listas';
import styles from './CatalogoListaSelector.module.css';

interface ResultadoCatalogo {
  items: CatalogoListaItem[];
  fornecedores: { id: number; nome: string }[];
  unidades: string[];
  total: number;
  pagina: number;
  tamanho: number;
}

interface Props {
  selecao: SelecaoCatalogo[];
  onChange: (selecao: SelecaoCatalogo[]) => void;
  idsIncluidos?: number[];
  disabled?: boolean;
  /** Changes with the authenticated account, tenant or impersonation context. */
  contexto: string;
}

export default function CatalogoListaSelector({ selecao, onChange, idsIncluidos = [], disabled = false, contexto }: Props) {
  const uid = useId();
  const [q, setQ] = useState('');
  const [origem, setOrigem] = useState('todos');
  const [unidade, setUnidade] = useState('');
  const [ordenar, setOrdenar] = useState('relevancia');
  const [pagina, setPagina] = useState(1);
  const [retry, setRetry] = useState(0);
  const chave = JSON.stringify([contexto, q, origem, unidade, ordenar, pagina, retry]);
  const [resultado, setResultado] = useState<{ chave: string; data: ResultadoCatalogo } | null>(null);
  const [opcoes, setOpcoes] = useState<{ contexto: string; fornecedores: ResultadoCatalogo['fornecedores']; unidades: string[] } | null>(null);
  const [falha, setFalha] = useState<{ chave: string; mensagem: string } | null>(null);

  useEffect(() => {
    let vigente = true;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      const params = {
        q, unidade, ordenar, pagina, tamanho: 40,
        origem: origem.startsWith('f:') ? 'fornecedor' : origem,
        ...(origem.startsWith('f:') ? { fornecedorId: origem.slice(2) } : {}),
      };
      api.get<ResultadoCatalogo>('/v1/items/catalogo-listas', { params, signal: abort.signal })
        .then(({ data }) => {
          if (!vigente) return;
          setOpcoes({ contexto, fornecedores: data.fornecedores, unidades: data.unidades });
          const semOrigem = (origem === 'fornecedor' && !data.fornecedores.length) ||
            (origem.startsWith('f:') && !data.fornecedores.some(f => origem === 'f:' + f.id));
          const semUnidade = unidade !== '' && !data.unidades.includes(unidade);
          if (semOrigem || semUnidade) {
            if (semOrigem) setOrigem('todos');
            if (semUnidade) { setUnidade(''); setOrdenar('relevancia'); }
            setPagina(1);
            return;
          }
          setResultado({ chave, data });
        })
        .catch(error => {
          if (vigente) setFalha({ chave, mensagem: getApiErrorMessage(error, 'Não foi possível consultar o catálogo.') });
        });
    }, 250);
    return () => { vigente = false; clearTimeout(timer); abort.abort(); };
  }, [chave, contexto, q, origem, unidade, ordenar, pagina, retry]);

  const data = resultado?.chave === chave ? resultado.data : null;
  const erro = falha?.chave === chave && !data ? falha.mensagem : null;
  const loading = !data && !erro;
  const fontes = opcoes?.contexto === contexto ? opcoes.fornecedores : [];
  const unidades = opcoes?.contexto === contexto ? opcoes.unidades : [];
  const totalPaginas = data ? Math.max(1, Math.ceil(data.total / data.tamanho)) : 1;
  const selectedIds = new Set(selecao.map(s => s.item.id));
  const jaIncluidos = new Set(idsIncluidos);

  const toggle = (item: CatalogoListaItem) => {
    if (disabled || jaIncluidos.has(item.id)) return;
    if (selectedIds.has(item.id)) onChange(selecao.filter(s => s.item.id !== item.id));
    else if (selecao.length < MAX_SELECAO_CATALOGO) onChange([...selecao, { item, quantidadeMinima: '0' }]);
  };

  return (
    <section aria-label="Seleção de itens do catálogo">
      <Form.Group controlId={uid + '-busca'} className="mb-2">
        <Form.Label>Buscar produto ou código do fornecedor</Form.Label>
        <Form.Control type="search" value={q} maxLength={200} placeholder="Ex.: limão" disabled={disabled}
          onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
          onChange={e => { setQ(e.target.value); setPagina(1); }} />
        <Form.Text>Os resultados não dependem de acentos ou maiúsculas.</Form.Text>
      </Form.Group>
      <div className={styles.filtros + ' mb-3'}>
        <Form.Group controlId={uid + '-origem'}>
          <Form.Label>Origem / fornecedor</Form.Label>
          <Form.Select value={origem} disabled={disabled}
            onChange={e => { setOrigem(e.target.value); setPagina(1); }}>
            <option value="todos">Todas as origens</option>
            <option value="restaurante">Restaurante (sem fornecedor)</option>
            {fontes.length > 0 && <option value="fornecedor">Todos os fornecedores</option>}
            {fontes.map(f => <option key={f.id} value={'f:' + f.id}>{f.nome}</option>)}
          </Form.Select>
        </Form.Group>
        <Form.Group controlId={uid + '-unidade'}>
          <Form.Label>Unidade</Form.Label>
          <Form.Select value={unidade} disabled={disabled}
            onChange={e => { setUnidade(e.target.value); setOrdenar('relevancia'); setPagina(1); }}>
            <option value="">Todas as unidades</option>
            {unidades.map(u => <option key={u} value={u}>{u}</option>)}
          </Form.Select>
        </Form.Group>
        <Form.Group controlId={uid + '-ordenar'}>
          <Form.Label>Ordenar</Form.Label>
          <Form.Select value={ordenar} disabled={disabled}
            onChange={e => { setOrdenar(e.target.value); setPagina(1); }}>
            <option value="relevancia">Relevância / nome</option>
            <option value="preco-asc" disabled={!unidade}>Menor preço</option>
            <option value="preco-desc" disabled={!unidade}>Maior preço</option>
          </Form.Select>
          {!unidade && <Form.Text>Escolha uma unidade para comparar preços.</Form.Text>}
        </Form.Group>
      </div>
      <p className="small text-muted mb-2">Preços unitários de referência cadastrados no catálogo. Não são novas cotações.</p>
      {loading && <p role="status"><Spinner size="sm" animation="border" /> Consultando catálogo…</p>}
      {erro && <Alert variant="danger" role="alert">{erro}{' '}
        <Button type="button" variant="outline-danger" size="sm" disabled={disabled} onClick={() => setRetry(v => v + 1)}>Tentar novamente</Button>
      </Alert>}
      {data && <>
        <p className="small mb-2" role="status">{data.total} produto(s) encontrado(s)</p>
        {!data.items.length && <p className="text-muted">Nenhum produto nesta página. Altere os filtros ou volte à primeira página.</p>}
        {!!data.items.length && <div className={styles.resultados}>
          {data.items.map(item => {
            const incluido = jaIncluidos.has(item.id);
            const marcado = selectedIds.has(item.id);
            const id = uid + '-item-' + item.id;
            return <div key={item.id} className={styles.item}>
              <Form.Check id={id} type="checkbox" checked={incluido || marcado}
                disabled={disabled || incluido || (!marcado && selecao.length >= MAX_SELECAO_CATALOGO)}
                aria-label={'Selecionar ' + item.nome + ' — ' + (item.fornecedor?.nome ?? 'sem fornecedor') + ' — ' + item.unidadeMedida}
                onChange={() => toggle(item)} />
              <div>
                <label htmlFor={id} className="fw-semibold">{item.nome}</label>
                <div className="small">{item.fornecedor?.nome ?? 'Restaurante · Sem fornecedor vinculado'}</div>
                <div className="small text-muted">Unidade: {item.unidadeMedida}{item.codigoFornecedor ? ' · Código: ' + item.codigoFornecedor : ''}</div>
                {incluido && <div className="small text-muted">Já está nesta lista</div>}
              </div>
              <div className={styles.preco}>
                <strong>{precoCatalogo(item.precoAtual)}</strong>
                {item.precoAtual !== null && <div className="small text-muted">por {item.unidadeMedida}</div>}
                {item.precoAtualizadoEm && <div className="small text-muted">
                  Atualizado em {new Date(item.precoAtualizadoEm).toLocaleDateString('pt-BR')}
                </div>}
              </div>
            </div>;
          })}
        </div>}
        <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
          <Button type="button" size="sm" variant="outline-secondary" disabled={disabled || pagina <= 1} onClick={() => setPagina(v => v - 1)}>Anterior</Button>
          <span className="small">Página {pagina} de {totalPaginas}</span>
          <Button type="button" size="sm" variant="outline-secondary" disabled={disabled || pagina >= totalPaginas} onClick={() => setPagina(v => v + 1)}>Próxima</Button>
          {pagina > totalPaginas && <Button type="button" size="sm" variant="outline-secondary" disabled={disabled} onClick={() => setPagina(1)}>Primeira página</Button>}
        </div>
      </>}
      <div className="mt-3">
        <div className="d-flex justify-content-between align-items-center">
          <strong>{selecao.length} selecionado(s)</strong>
          {!!selecao.length && <Button type="button" size="sm" variant="outline-secondary" disabled={disabled} onClick={() => onChange([])}>Limpar seleção</Button>}
        </div>
        {selecao.length >= MAX_SELECAO_CATALOGO && <p className="small text-muted">Limite de 200 itens por operação.</p>}
        {selecao.map(s => (
          <div className={styles.selecionado} key={s.item.id}>
            <div className="small" style={{ overflowWrap: 'anywhere' }}>
              <strong>{s.item.nome}</strong><div>{s.item.fornecedor?.nome ?? 'Restaurante'} · {s.item.unidadeMedida}</div>
            </div>
            <Form.Group controlId={uid + '-min-' + s.item.id}>
              <Form.Label className="small">Qtd. mínima</Form.Label>
              <Form.Control size="sm" type="text" inputMode="decimal" disabled={disabled} value={s.quantidadeMinima}
                isInvalid={!quantidadeCatalogoValida(s.quantidadeMinima)}
                onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                onChange={e => onChange(selecao.map(v => v.item.id === s.item.id ? { ...v, quantidadeMinima: e.target.value } : v))} />
            </Form.Group>
            <Button type="button" className={styles.remover} variant="outline-secondary" size="sm" disabled={disabled}
              aria-label={'Remover ' + s.item.nome + ' da seleção'} onClick={() => onChange(selecao.filter(v => v.item.id !== s.item.id))}>Remover</Button>
          </div>
        ))}
      </div>
    </section>
  );
}
