'use client';

import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Form } from 'react-bootstrap';
import api, { getApiErrorMessage, getApiErrorStatus } from '@/lib/api';
import { dataBR } from '@/lib/formatar';
import { useAuth } from '@/contexts/AuthContext';

const estados = {
  PENDENTE: ['Aguardando decisão', 'secondary'],
  RETIRADA: ['Retirada', 'secondary'],
  RECUSADA: ['Recusada', 'danger'],
  APROVADA: ['Aprovada · horas reservadas', 'primary'],
  REVISAO: ['Requer conferência', 'warning'],
  EFETIVADA: ['Efetivada · horas debitadas', 'success'],
  CANCELADA: ['Cancelada', 'secondary'],
};
type Saldo = { apurado: number | null; reservado: number; disponivel: number | null; bloqueio: string | null };
type Turno = { data: string; entrada: string; saida: string; intervaloMinutos: number; cargaMinutos: number };
type Previa = Turno & { assinatura: string; saldo: Saldo; depois: number };
type Pedido = Turno & {
  id: number; situacao: keyof typeof estados; motivo: string | null; usuario: { nome: string };
  estornoId: number | null;
};
type Quadro = { hoje: string; habilitada: boolean; pedidos: Pedido[]; saldo?: Saldo };
type Props = { gestor?: boolean; aoDecidir?: () => void; aoAtualizar?: () => void };

function horas(v: number | null) {
  if (v === null) return '—';
  const n = Math.abs(v);
  return (v < 0 ? '−' : '') + String(Math.floor(n / 60)).padStart(2, '0') + 'h' + String(n % 60).padStart(2, '0');
}

function Resumo({ saldo }: { saldo: Saldo }) {
  return <div className="d-flex flex-wrap gap-3 mb-2">
    <div><small>Apurado</small><div>{horas(saldo.apurado)}</div></div>
    <div><small>Reservado</small><div>{horas(saldo.reservado)}</div></div>
    <div><small>Disponível</small><div><strong>{horas(saldo.disponivel)}</strong></div></div>
  </div>;
}

function Descricao({ turno }: { turno: Turno }) {
  return <div className="small">
    {turno.entrada} às {turno.saida}{turno.saida < turno.entrada && ' do dia seguinte'} · {turno.intervaloMinutos} min de intervalo
    {' '}· <strong>{horas(turno.cargaMinutos)} de trabalho</strong>
  </div>;
}

export default function FolgasCompensatorias(props: Props) {
  const { user } = useAuth();
  if (!user || (!props.gestor && user.role !== 'COLLABORATOR')) return null;
  return <Painel key={`${user.id}-${user.restauranteId}-${user.impersonating}`} {...props} />;
}

function Painel({ gestor = false, aoDecidir, aoAtualizar }: Props) {
  const base = gestor ? '/v1/admin/folgas' : '/v1/collaborator/folgas';
  const [quadro, setQuadro] = useState<Quadro | null>(null);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [data, setData] = useState('');
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [aberto, setAberto] = useState<number | null>(null);
  const [motivo, setMotivo] = useState('');
  const [revisao, setRevisao] = useState(0);

  useEffect(() => {
    let ativo = true;
    setOcupado(true);
    api.get<Quadro>(base).then(({ data: resposta }) => {
      if (ativo && Array.isArray(resposta?.pedidos)) setQuadro(resposta);
    }).catch(e => {
      if (!ativo) return;
      setQuadro(null);
      if (getApiErrorStatus(e) !== 404) setErro('Não foi possível consultar as folgas.');
    }).finally(() => { if (ativo) setOcupado(false); });
    return () => { ativo = false; };
  }, [base, revisao]);

  function limpar() {
    setAberto(null);
    setMotivo('');
    setPrevia(null);
    setErro('');
    setSucesso('');
  }

  function atualizar(mensagem = '') {
    limpar();
    setSucesso(mensagem);
    setRevisao(v => v + 1);
  }

  async function conferir(p?: Pedido) {
    limpar();
    if (p) {
      if (aberto === p.id) return;
      setAberto(p.id);
      if (p.situacao !== 'REVISAO' && p.situacao !== 'PENDENTE') return;
    }
    setOcupado(true);
    try {
      const { data: resultado } = p
        ? await api.get<Previa>(base + '/' + p.id + '/previa')
        : await api.get<Previa>(base + '/previa', { params: { data } });
      setPrevia(resultado);
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não foi possível conferir o turno.'));
    } finally { setOcupado(false); }
  }

  async function enviar(mensagem: string, caminho?: string, corpo?: object) {
    setOcupado(true);
    setErro('');
    setSucesso('');
    try {
      if (caminho) await api.put(base + '/' + caminho, corpo ?? {});
      else await api.post(base, { data, assinatura: previa?.assinatura });
      setData('');
      atualizar(mensagem);
      if (caminho?.endsWith('/estornar') || caminho?.endsWith('/efetivar')) aoDecidir?.();
    } catch (e) {
      setPrevia(null);
      setErro(getApiErrorMessage(e, 'Não foi possível concluir. Atualize os pedidos antes de tentar novamente.'));
    } finally { setOcupado(false); }
  }

  if (!quadro) return erro ? <Alert variant="warning">{erro} <Button variant="link" onClick={() => atualizar()}>Tentar novamente</Button></Alert> : null;
  if (!gestor && !quadro.habilitada && !quadro.pedidos.length) return null;
  const pendentes = quadro.pedidos.filter(p => ['PENDENTE', 'REVISAO', 'APROVADA'].includes(p.situacao));
  const historico = quadro.pedidos.filter(p => !pendentes.includes(p));
  const falha = erro && <Alert variant="warning" className="mt-2 mb-1" role="alert">{erro}</Alert>;

  function linha(p: Pedido) {
    const [texto, cor] = estados[p.situacao];
    const pendente = p.situacao === 'PENDENTE';
    const revisar = p.situacao === 'REVISAO';
    const estornar = p.situacao === 'EFETIVADA';
    const decidir = (acao: string, msg: string) => enviar(msg, p.id + '/' + acao, { motivo: motivo.trim() });
    return <div key={p.id} className="border-top py-3 text-break">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <strong>{gestor && p.usuario.nome + ' · '}{dataBR(p.data)}</strong>
        <Badge bg={cor} text={revisar ? 'dark' : undefined}>{p.estornoId ? 'Estornada' : texto}</Badge>
      </div>
      <Descricao turno={p} />
      {p.motivo && <div className="small mt-1">{p.motivo}</div>}
      {p.estornoId && <small>O crédito foi devolvido. A gestão pode reclassificar o dia.</small>}
      {!gestor && pendente && <Button size="sm" className="mt-2" variant="outline-danger"
        onClick={() => enviar('Pedido retirado.', p.id + '/retirar')}>Retirar pedido</Button>}
      {gestor && (pendente || revisar || p.situacao === 'APROVADA' || estornar) && (
        <Button size="sm" className="mt-2" variant="outline-primary" aria-expanded={aberto === p.id}
          onClick={() => conferir(p)}>{aberto === p.id ? 'Fechar' : pendente ? 'Analisar' : revisar ? 'Conferir' : estornar ? 'Estornar' : 'Cancelar folga'}</Button>
      )}
      {aberto === p.id && <div className="mt-2">
        {falha}
        {previa && <>
          <Resumo saldo={previa.saldo} />
          <p className="mb-2">Após a {revisar ? 'efetivação' : 'reserva'} sobram <strong>{horas(previa.depois)}</strong>.</p>
          <Button size="sm" onClick={() => revisar
            ? enviar('Folga efetivada.', p.id + '/efetivar')
            : enviar('Pedido aprovado. Horas reservadas.', p.id + '/aprovar')}>
            {revisar ? 'Efetivar folga' : 'Aprovar e reservar ' + horas(p.cargaMinutos)}
          </Button>
        </>}
        {estornar && <p>O estorno devolve {horas(p.cargaMinutos)} e converte a data em folga comum. As batidas são preservadas.</p>}
        <Form.Group className="my-2" controlId={'motivo-folga-' + p.id}>
          <Form.Label>Motivo {pendente ? 'da recusa' : estornar ? 'do estorno' : 'do cancelamento'}</Form.Label>
          <Form.Control value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={500} />
        </Form.Group>
        <Button size="sm" variant="outline-danger" disabled={!motivo.trim()} onClick={() => pendente
          ? decidir('recusar', 'Pedido recusado.') : estornar ? decidir('estornar', 'Estorno registrado. Dia convertido em folga comum.')
          : decidir('cancelar', 'Folga cancelada.')}>
          {pendente ? 'Recusar pedido' : estornar ? 'Confirmar estorno' : 'Confirmar cancelamento'}
        </Button>
      </div>}
    </div>;
  }

  return (
    <section className="border rounded p-3 mb-3" id="folgas" aria-label="Folgas compensatórias" aria-busy={ocupado}>
      <fieldset disabled={ocupado}>
        <div className="d-flex gap-2 flex-wrap justify-content-between align-items-center mb-2">
          <h2 className="h6 mb-0">Trocar horas por folga</h2>
          <Button size="sm" variant="outline-secondary" onClick={() => { atualizar(); aoAtualizar?.(); }}>Atualizar pedidos</Button>
        </div>
        {gestor && <Form.Check id="habilitar-folgas" type="switch" checked={quadro.habilitada}
          label="Permitir pedidos neste restaurante" onChange={e => enviar('Configuração salva.', 'configuracao', { habilitada: e.target.checked })} />}
        <p className="small mb-2">{quadro.habilitada
          ? 'A troca vale para o turno inteiro. As horas ficam reservadas após a aprovação e são descontadas no dia da folga.'
          : 'Novos pedidos e aprovações estão desativados. As folgas aprovadas continuam válidas.'}</p>
        {quadro.saldo && <>
          <div className="small mb-1">Posição em {dataBR(quadro.hoje)}</div>
          <Resumo saldo={quadro.saldo} />
          {quadro.saldo.bloqueio && <p>{quadro.saldo.bloqueio}</p>}
        </>}
        {quadro.habilitada && !gestor && !quadro.saldo?.bloqueio && <>
          <div className="d-flex flex-wrap align-items-end gap-2 mb-2">
            <Form.Group controlId="data-folga">
              <Form.Label>Data de início do turno</Form.Label>
              <Form.Control type="date" value={data} onChange={e => { limpar(); setData(e.target.value); }} />
            </Form.Group>
            <Button variant="outline-primary" disabled={!data || data <= quadro.hoje} onClick={() => conferir()}>Conferir turno</Button>
          </div>
          {data && data <= quadro.hoje && <p className="small">Escolha uma data futura.</p>}
          {previa && <div className="border-start border-primary border-3 ps-3 my-3">
            <strong>{dataBR(previa.data)}</strong>
            <Descricao turno={previa} />
            <div className="mb-2">Disponível agora {horas(previa.saldo.disponivel)} · após aprovação <strong>{horas(previa.depois)}</strong></div>
            <Button onClick={() => enviar('Pedido enviado ao gestor. As horas continuam disponíveis.')}>Solicitar folga</Button>
          </div>}
        </>}
        {!aberto && falha}
        {sucesso && <div role="status" className="my-2">{sucesso}</div>}
        {!!pendentes.length && <h3 className="h6 mt-3">Em andamento</h3>}
        {pendentes.map(linha)}
        {!!historico.length && <details className="mt-2"><summary>Histórico de folgas ({historico.length})</summary>{historico.map(linha)}</details>}
      </fieldset>
    </section>
  );
}
