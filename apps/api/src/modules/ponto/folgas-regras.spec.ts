import { ConflictException } from '@nestjs/common';
import { calcularDisponivel, conferirCarga, sobrepoeAtestado } from './folgas-regras';

const saldo = { saldoMinutos: 480, diasPendentes: 0, diasSemReferencia: 0 };
describe('Banco de horas para folgas', () => {
  it('desconta a reserva uma única vez e não credita durante a solicitação', () => {
    expect(calcularDisponivel(saldo, 0).disponivel).toBe(480);
    expect(calcularDisponivel(saldo, 405).disponivel).toBe(75);
    expect(calcularDisponivel({ ...saldo, saldoMinutos: 75 }, 0).disponivel).toBe(75);
    expect(conferirCarga(calcularDisponivel(saldo, 0), 405)).toBe(75);
    expect(conferirCarga(calcularDisponivel(saldo, 75), 405)).toBe(0);
    expect(() => conferirCarga(calcularDisponivel(saldo, 76), 405)).toThrow('insuficiente');
  });
  it.each([null, { ...saldo, diasPendentes: 1 }, { ...saldo, diasSemReferencia: 1 }, { ...saldo, saldoMinutos: null }])(
    'não usa saldo incerto %j', (parcial) => {
      const resumo = calcularDisponivel(parcial, 0);
      expect(resumo.disponivel).toBeNull();
      expect(() => conferirCarga(resumo, 1)).toThrow(ConflictException);
    });
  it('atestado na virada do mês conflita apenas se atingir o turno', () => {
    const inicio = new Date('2026-12-01T00:00:00Z');
    const atestado = { inicio, fim: inicio, horaInicio: null, horaFim: null };
    const teste = (horas = {}) => sobrepoeAtestado({ ...atestado, ...horas }, '2026-11-30', '17:45', '01:00');
    expect(teste()).toBe(true);
    expect(teste({ horaInicio: '00:59', horaFim: '03:00' })).toBe(true);
    expect(teste({ horaInicio: '01:00', horaFim: '04:00' })).toBe(false);
  });
});
