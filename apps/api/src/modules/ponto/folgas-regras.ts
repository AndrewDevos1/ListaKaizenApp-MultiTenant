import { ConflictException } from '@nestjs/common';
import { Atestado } from '@prisma/client';
import { adicionarDias, dataIso } from './espelho.service';

type Saldo = { saldoMinutos: number | null; diasPendentes: number; diasSemReferencia: number };

export function calcularDisponivel(saldo: Saldo | null | undefined, reservado: number) {
  const bloqueio = !saldo ? 'Defina a admissão no espelho de ponto.'
    : saldo.diasPendentes || saldo.diasSemReferencia ? 'Saldo parcial. Confira as pendências no espelho.'
    : saldo.saldoMinutos == null ? 'Ainda não há saldo apurado no vínculo.' : null;
  const apurado = saldo?.saldoMinutos ?? null;
  return { apurado, reservado, disponivel: bloqueio || apurado == null ? null : apurado - reservado, bloqueio };
}

export function conferirCarga(resumo: ReturnType<typeof calcularDisponivel>, carga: number) {
  if (resumo.disponivel === null) throw new ConflictException(resumo.bloqueio);
  if (resumo.disponivel < carga) throw new ConflictException('Saldo disponível insuficiente para o turno inteiro.');
  return resumo.disponivel - carga;
}

export function sobrepoeAtestado(
  atestado: Pick<Atestado, 'inicio' | 'fim' | 'horaInicio' | 'horaFim'>, data: string, entrada: string, saida: string,
) {
  const ultimoDia = saida < entrada ? adicionarDias(data, 1) : data;
  for (const dia of [data, ultimoDia]) {
    if (dia < dataIso(atestado.inicio) || dia > dataIso(atestado.fim)) continue;
    if (dia + (atestado.horaInicio ?? '00:00') < ultimoDia + saida &&
        dia + (atestado.horaFim ?? '24:00') > data + entrada) return true;
  }
  return false;
}
