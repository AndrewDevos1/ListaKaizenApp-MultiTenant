'use client';

import { rotuloPonto } from '@/lib/rotulos';
import SaldoAcumulado from '@/components/SaldoAcumulado';
import type { AcumuladoPonto } from '@/lib/espelho-rh';
import SeletorMes from '@/components/SeletorMes';
import { dataBR } from '@/lib/formatar';
import { useEffect, useState } from 'react';
import { Alert, Card, Form, OverlayTrigger, Spinner, Table, Tooltip } from 'react-bootstrap';
import { FiInfo } from 'react-icons/fi';
import api from '@/lib/api';
import styles from './EspelhoPonto.module.css';

type Batida = { id: number; tipo: 'ENTRADA' | 'PAUSA' | 'RETORNO' | 'SAIDA'; registradoEm: string };
type Lancamento = { tipo: string; minutosDelta: number; motivo: string };
type Dia = {
  foraDoVinculo?: boolean;
  data: string;
  batidas: Batida[];
  minutosPrevistos: number | null;
  minutosRealizados: number;
  minutosAbonados: number;
  minutosBancoHoras: number;
  folga?: 'PENDENTE' | 'APROVADA' | 'REVISAO';
  classificacao: { pedidoFolgaId?: number | null; tipo: 'FALTA' | 'FOLGA'; motivo?: string | null } | null;
  lancamentos: Lancamento[];
  pendente: boolean;
  aguardandoJornada?: boolean;
  saldoOperacionalMinutos: number | null;
};
type Espelho = {
  acumulado?: AcumuladoPonto | null;
  competencia: string;
  dias: Dia[];
  totais: {
    minutosRealizados: number;
    minutosAbonados: number;
    minutosBancoHoras: number;
    minutosPrevistos: number | null;
    saldoOperacionalMinutos: number | null;
    diasPendentes: number;
  };
};
const fuso = 'America/Sao_Paulo';
const horas = (valor: number) =>
  `${valor < 0 ? '-' : ''}${String(Math.floor(Math.abs(valor) / 60)).padStart(2, '0')}:${String(Math.abs(valor) % 60).padStart(2, '0')}`;

function dataBrasilia(data: Date) {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(data);
  const valor = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((parte) => parte.type === tipo)?.value;
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

function horaBatida(iso: string, dataOperacional: string) {
  const data = new Date(iso);
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', hour12: false }).format(data);
  return `${hora}${dataBrasilia(data) !== dataOperacional ? ' (+1 dia)' : ''}`;
}

function situacao(dia: Dia) {
  if (dia.foraDoVinculo) return '—';
  if (dia.pendente) return 'BATIDAS INCOMPLETAS';
  if (dia.classificacao?.pedidoFolgaId) return 'FOLGA COMPENSATÓRIA';
  if (dia.folga === 'REVISAO') return 'FOLGA EM CONFERÊNCIA';
  if (dia.folga === 'APROVADA') return 'FOLGA APROVADA · HORAS RESERVADAS';
  if (dia.folga === 'PENDENTE' && dia.aguardandoJornada) return 'FOLGA SOLICITADA';
  if (dia.classificacao) return dia.classificacao.tipo;
  if (dia.minutosAbonados > 0) return 'ATESTADO APROVADO';
  if (dia.batidas.length > 0) return 'FECHADO';
  if (dia.minutosPrevistos === 0) return 'FOLGA';
  if (dia.aguardandoJornada && dia.minutosPrevistos) return 'PREVISTO';
  if (dia.minutosPrevistos && dia.saldoOperacionalMinutos !== null) return 'SEM BATIDAS';
  if (dia.lancamentos.length > 0) return 'AJUSTE';
  return '—';
}

const dicas = {
  Previsto: 'Tempo de trabalho definido na escala do dia, já descontado o intervalo previsto. Em folga, a carga é zero. “Sem referência” indica que falta uma escala para comparar.',
  Realizado: 'Tempo trabalhado entre as batidas, sem contar os intervalos. Cada período é arredondado para o minuto mais próximo.',
  Abonado: 'Tempo de ausência coberto por atestado aprovado. Cobre apenas o tempo previsto que ficou sem trabalho, sem contar duas vezes o mesmo período.',
  Banco: 'Créditos e débitos desta data, incluindo folgas compensatórias efetivadas e estornos. Uma reserva ainda não é um débito.',
  Saldo: 'Do realizado com abono, descontamos o previsto. Aplicamos a tolerância e somamos os ajustes. Positivo indica horas a mais e negativo, a menos. O valor não entra automaticamente no banco.',
  Status: 'Fechado indica que a saída foi registrada, mesmo que o saldo seja negativo. Sem batidas, a diferença aparece ao fim do turno e não registra falta. Batidas incompletas deixam o saldo pendente.',
};

function CabecalhoEspelho() {
  const [ativa, setAtiva] = useState<string | null>(null);
  const ocultar = (titulo: string) => setAtiva(atual => atual === titulo ? null : atual);
  return (
    <thead>
      <tr>
        <th scope="col">Data operacional</th>
        <th scope="col">Batidas reais</th>
        {Object.entries(dicas).map(([titulo, texto]) => (
          <th key={titulo} scope="col">
            <OverlayTrigger
              placement="top" flip rootClose rootCloseEvent="mousedown" transition={false}
              trigger="focus"
              show={ativa === titulo}
              onToggle={abrir => abrir ? setAtiva(titulo) : ocultar(titulo)}
              overlay={<Tooltip id={`espelho-${titulo}`} className={styles.dica}>{texto}</Tooltip>}
            >
              <button
                className={styles.coluna}
                type="button"
                onPointerEnter={event => { if (event.pointerType === 'mouse') setAtiva(titulo); }}
                onPointerLeave={event => { if (event.pointerType === 'mouse') ocultar(titulo); }}
                onClick={() => setAtiva(titulo)}
              >
                {titulo}<FiInfo aria-hidden="true" />
              </button>
            </OverlayTrigger>
          </th>
        ))}
      </tr>
    </thead>
  );
}

export default function EspelhoPontoPage() {
  const [competencia, setCompetencia] = useState(() => dataBrasilia(new Date()).slice(0, 7));
  const [espelho, setEspelho] = useState<Espelho | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    setErro('');
    api.get<Espelho>('/v1/collaborator/espelho-ponto', { params: { competencia, acumulado: true } })
      .then(({ data }) => { if (ativo) setEspelho(data); })
      .catch(() => { if (ativo) { setEspelho(null); setErro('Não foi possível carregar o espelho do mês selecionado.'); } })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [competencia]);

  return (
    <Card>
      <Card.Header className="d-flex align-items-center justify-content-between flex-wrap gap-3">
        <strong>Meu Espelho Mensal / Banco de Horas</strong>
        <Form.Group controlId="competencia-espelho">
          <Form.Label className="mb-1">Mês de referência</Form.Label>
          <SeletorMes value={competencia} onChange={setCompetencia} />
        </Form.Group>
      </Card.Header>
      <Card.Body>
        {erro && <Alert variant="danger" role="alert">{erro}</Alert>}
        {carregando && <div role="status"><Spinner animation="border" /> Carregando espelho...</div>}
        {!carregando && espelho && (
          <>
            <SaldoAcumulado dados={espelho.acumulado} />
            <Table responsive hover>
              <CabecalhoEspelho />
              <tbody>
                {espelho.dias.map((dia) => <tr key={dia.data}>
                  <td>{dataBR(dia.data)}</td>
                  <td>
                    {dia.batidas.length ? (
                      <div className="d-flex flex-column gap-1">
                        {dia.batidas.map((batida) => (
                          <span key={batida.id}>{rotuloPonto(batida.tipo)}: {horaBatida(batida.registradoEm, dia.data)}</span>
                        ))}
                      </div>
                    ) : '—'}
                  </td>
                  <td>{dia.foraDoVinculo ? 'Fora do vínculo' : dia.minutosPrevistos === null ? 'Sem referência' : horas(dia.minutosPrevistos)}</td>
                  <td>{horas(dia.minutosRealizados)}</td>
                  <td>{horas(dia.minutosAbonados)}</td>
                  <td>{horas(dia.minutosBancoHoras)}</td>
                  <td>{dia.pendente ? 'Pendente'
                    : dia.aguardandoJornada ? '—'
                    : dia.saldoOperacionalMinutos === null ? 'Não apurável' : horas(dia.saldoOperacionalMinutos)}</td>
                  <td>{situacao(dia)}</td>
                </tr>)}
              </tbody>
            </Table>
            <div className="d-flex flex-wrap gap-3" aria-label="Totais do mês">
              <span>Realizado: <strong>{horas(espelho.totais.minutosRealizados)}</strong></span>
              <span>Previsto: <strong>{espelho.totais.minutosPrevistos === null ? 'Sem referência' : horas(espelho.totais.minutosPrevistos)}</strong></span>
              <span>Abonado: <strong>{horas(espelho.totais.minutosAbonados)}</strong></span>
              <span>Ajustes do banco: <strong>{horas(espelho.totais.minutosBancoHoras)}</strong></span>
              <span>Saldo operacional: <strong>{espelho.totais.diasPendentes > 0 ? 'Pendente'
                : espelho.totais.saldoOperacionalMinutos === null ? 'Não apurável' : horas(espelho.totais.saldoOperacionalMinutos)}</strong></span>
            </div>
            <p className="text-muted mt-3 mb-0">
              As batidas após a meia-noite permanecem vinculadas à data da entrada. Horários em Brasília.
              {' '}O total considera os turnos já apurados. Sem batidas, a diferença aparece ao fim do turno e não gera falta automática.
            </p>
          </>
        )}
      </Card.Body>
    </Card>
  );
}
