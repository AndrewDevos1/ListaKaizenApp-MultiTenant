'use client';

import FolgasCompensatorias from '@/components/FolgasCompensatorias';
import SaldoAcumulado from '@/components/SaldoAcumulado';
import type { AcumuladoPonto } from '@/lib/espelho-rh';
import SeletorMes from '@/components/SeletorMes';
import { useEffect, useState } from 'react';
import { Alert, Card, Form, Spinner, Table } from 'react-bootstrap';
import api from '@/lib/api';
import { dataBR } from '@/lib/formatar';

type Lancamento = { id: number; tipo: string; minutosDelta: number; dataReferencia: string; motivo: string };
type Semana = { inicio: string; fim: string; foraDoVinculo?: boolean; pendente?: boolean; diasPendentes?: number; minutosPrevistos: number | null; minutosRealizados: number; minutosAbonados: number; minutosBancoHoras: number; saldoOperacionalMinutos: number | null };
type Resposta = { acumulado?: AcumuladoPonto | null; competencia: string; lancamentos: Lancamento[]; minutosMes: number; minutosTotalLancado: number; semanas?: Semana[] };

const horas = (v: number) => `${v < 0 ? '-' : '+'}${String(Math.floor(Math.abs(v) / 60)).padStart(2, '0')}:${String(Math.abs(v) % 60).padStart(2, '0')}`;
const mesAtual = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);

export default function BancoHorasColaboradorPage() {
  const [competencia, setCompetencia] = useState(mesAtual);
  const [dados, setDados] = useState<Resposta | null>(null);
  const [revisao, setRevisao] = useState(0);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    let ativo = true;
    setErro('');
    api.get<Resposta>('/v1/collaborator/banco-horas', { params: { competencia } })
      .then(({ data }) => { if (ativo) setDados(data); })
      .catch(() => { if (ativo) { setDados(null); setErro('Não foi possível carregar o banco de horas.'); } })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [competencia, revisao]);

  return (
    <Card>
      <Card.Header className="d-flex align-items-center justify-content-between flex-wrap gap-3">
        <strong>Meu Banco de Horas</strong>
        <Form.Group controlId="competencia-banco">
          <Form.Label className="mb-1">Mês de referência</Form.Label>
          <SeletorMes value={competencia} onChange={mes => {
            if (mes !== competencia) { setCarregando(true); setCompetencia(mes); }
          }} />
        </Form.Group>
      </Card.Header>
      <Card.Body>
        {erro && <Alert variant="danger" role="alert">{erro}</Alert>}
        {carregando && <div role="status"><Spinner animation="border" /> Carregando...</div>}
        {!carregando && dados && (
          <>
            <SaldoAcumulado dados={dados.acumulado} />
            <FolgasCompensatorias aoAtualizar={() => setRevisao(v => v + 1)} />
            <h2 className="h6">Apuração semanal</h2>
            {!!dados.semanas?.length && <Table responsive hover size="sm" className="mb-4">
              <caption>De segunda a domingo, conforme a jornada vigente em cada dia do vínculo. O saldo soma os dias apurados, incluindo tolerâncias e ajustes.</caption>
              <thead><tr><th>Semana</th><th>Previsto</th><th>Realizado</th><th>Abono</th><th>Saldo</th></tr></thead>
              <tbody>
                {dados.semanas.map((semana) => (
                  <tr key={semana.inicio}>
                    <td>{dataBR(semana.inicio)} – {dataBR(semana.fim)}</td>
                    <td>{semana.minutosPrevistos === null ? '—' : horas(semana.minutosPrevistos)}</td>
                    <td>{horas(semana.minutosRealizados)}</td>
                    <td>{horas(semana.minutosAbonados)}</td>
                    <td>{semana.foraDoVinculo ? 'Fora do vínculo'
                      : semana.saldoOperacionalMinutos !== null ? horas(semana.saldoOperacionalMinutos)
                      : semana.diasPendentes ? 'Pendente · batidas incompletas'
                      : semana.pendente === false ? 'Não apurável' : 'Aguardando fim da semana'}</td>
                  </tr>
                ))}
              </tbody>
            </Table>}
            <h2 className="h6">Lançamentos e compensações</h2>
            <div className="d-flex flex-wrap gap-3 mb-3" aria-label="Totais lançados">
              <span>No mês <strong>{horas(dados.minutosMes)}</strong></span>
              <span>Em todos os meses <strong>{horas(dados.minutosTotalLancado)}</strong></span>
            </div>
            <Table responsive hover size="sm">
              <thead><tr><th>Data</th><th className="d-none d-sm-table-cell">Tipo</th><th>Saldo</th><th>Motivo</th></tr></thead>
              <tbody>
                {dados.lancamentos.map((l) => <tr key={l.id}><td>{dataBR(l.dataReferencia)}</td><td className="d-none d-sm-table-cell">{l.tipo === 'FOLGA_COMPENSATORIA' ? 'Folga compensatória' : l.tipo}</td><td>{horas(l.minutosDelta)}</td><td>{l.motivo}</td></tr>)}
                {!dados.lancamentos.length && <tr><td colSpan={4}>Nenhum lançamento neste mês.</td></tr>}
              </tbody>
            </Table>
            <p className="text-muted mb-0">O extrato lista todos os lançamentos, inclusive os de datas futuras ou fora do vínculo.</p>
          </>
        )}
      </Card.Body>
    </Card>
  );
}
