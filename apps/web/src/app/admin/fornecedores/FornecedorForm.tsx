'use client';

import { Form } from 'react-bootstrap';

export interface ListaOpcao {
  id: number;
  nome: string;
}

export interface FornecedorFormValue {
  nome: string;
  cnpj: string;
  telefone: string;
  email: string;
  contato: string;
  meioEnvio: string;
  responsavel: string;
  observacao: string;
  listaIds: number[];
}

export interface FornecedorApi {
  id: number;
  nome: string;
  cnpj: string | null;
  telefone: string | null;
  email: string | null;
  contato: string | null;
  meioEnvio: string | null;
  responsavel: string | null;
  observacao: string | null;
  ativo: boolean;
  listas: ListaOpcao[];
  _count?: { itens: number };
  itens?: { id: number; nome: string; unidadeMedida: string }[];
}

export const FORM_VAZIO: FornecedorFormValue = {
  nome: '', cnpj: '', telefone: '', email: '', contato: '', meioEnvio: '', responsavel: '', observacao: '', listaIds: [],
};

export const paraForm = (f: FornecedorApi): FornecedorFormValue => ({
  nome: f.nome,
  cnpj: f.cnpj ?? '',
  telefone: f.telefone ?? '',
  email: f.email ?? '',
  contato: f.contato ?? '',
  meioEnvio: f.meioEnvio ?? '',
  responsavel: f.responsavel ?? '',
  observacao: f.observacao ?? '',
  listaIds: f.listas.map((l) => l.id),
});

export const mensagemErro = (e: unknown): string => {
  const m = (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
  return (Array.isArray(m) ? m.join('; ') : m) ?? 'Erro inesperado';
};

const CAMPOS: { k: Exclude<keyof FornecedorFormValue, 'listaIds'>; label: string; extra?: object }[] = [
  { k: 'nome', label: 'Nome', extra: { required: true, maxLength: 200 } },
  { k: 'cnpj', label: 'CNPJ', extra: { maxLength: 30 } },
  { k: 'telefone', label: 'Telefone', extra: { maxLength: 40 } },
  { k: 'email', label: 'E-mail', extra: { type: 'email', maxLength: 200 } },
  { k: 'contato', label: 'Contato', extra: { maxLength: 200 } },
  { k: 'meioEnvio', label: 'Meio de envio', extra: { maxLength: 60 } },
  { k: 'responsavel', label: 'Responsável', extra: { maxLength: 120 } },
  { k: 'observacao', label: 'Observação', extra: { as: 'textarea', rows: 3, maxLength: 1000 } },
];

export default function FornecedorForm({
  value, onChange, listas, idPrefix,
}: { value: FornecedorFormValue; onChange: (v: FornecedorFormValue) => void; listas: ListaOpcao[]; idPrefix: string }) {
  const alternar = (id: number) =>
    onChange({ ...value, listaIds: value.listaIds.includes(id) ? value.listaIds.filter((x) => x !== id) : [...value.listaIds, id] });
  return (
    <>
      {CAMPOS.map(({ k, label, extra }) => (
        <Form.Group className="mb-2" controlId={`${idPrefix}-${k}`} key={k}>
          <Form.Label>{label}</Form.Label>
          <Form.Control value={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.value })} {...extra} />
        </Form.Group>
      ))}
      <fieldset className="mb-2">
        <legend className="fs-6">Listas associadas</legend>
        {listas.length === 0 && <small className="text-muted">Nenhuma lista disponível neste restaurante.</small>}
        {listas.map((l) => (
          <Form.Check
            key={l.id}
            type="checkbox"
            id={`${idPrefix}-lista-${l.id}`}
            label={l.nome}
            checked={value.listaIds.includes(l.id)}
            onChange={() => alternar(l.id)}
          />
        ))}
      </fieldset>
    </>
  );
}
