import { ForbiddenException } from '@nestjs/common';
import { EscalaController } from './escala.controller';
import { JornadaExcecoesController } from './jornada-excecoes.controller';
import { EscalaService } from './escala.service';
import { JornadaExcecoesService } from './jornada-excecoes.service';

const actor = { id: 11, role: 'COLLABORATOR', restauranteId: 3 };

describe('jornada: autorização e leitura atômicas', () => {
  it('controllers bloqueiam colaborador sem alvo explícito antes da transação', async () => {
    const escala = new EscalaController({ listar: jest.fn() } as any);
    const excecao = new JornadaExcecoesController({ listar: jest.fn() } as any);
    await expect(escala.listar(3, actor)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(excecao.listar(actor)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('criação de escala revalida módulo no transaction client antes de gravar', async () => {
    const tx = { $queryRaw: jest.fn().mockResolvedValue([{ modulo_ponto: false }]), escalaTrabalho: { create: jest.fn() } };
    const service = new EscalaService({ $transaction: (fn: (value: typeof tx) => unknown) => fn(tx) } as any);
    await expect(service.criar(3, actor.id, { usuarioId: 12, nome: 'Sintética', vigenciaInicio: '2030-01-01', dias: [] }, actor)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.escalaTrabalho.create).not.toHaveBeenCalled();
  });

  it('salvar exceção revalida módulo no transaction client antes de gravar', async () => {
    const tx = { $queryRaw: jest.fn().mockResolvedValue([{ modulo_ponto: false }]), jornadaExcecao: { create: jest.fn() } };
    const service = new JornadaExcecoesService({ $transaction: (fn: (value: typeof tx) => unknown) => fn(tx) } as any);
    await expect(service.salvar(3, actor.id, { usuarioId: 12, data: '2030-01-01', trabalha: false, chaveIdempotencia: 'synthetic' }, actor)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.jornadaExcecao.create).not.toHaveBeenCalled();
  });

  it('cancelamento de escala revalida módulo antes de buscar ou alterar alvo', async () => {
    const tx = { $queryRaw: jest.fn().mockResolvedValue([{ modulo_ponto: false }]), escalaTrabalho: { findUnique: jest.fn(), delete: jest.fn() } };
    const service = new EscalaService({ $transaction: (fn: (value: typeof tx) => unknown) => fn(tx) } as any);
    await expect(service.cancelar(3, actor.id, 5, actor)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.escalaTrabalho.findUnique).not.toHaveBeenCalled();
    expect(tx.escalaTrabalho.delete).not.toHaveBeenCalled();
  });

  it('cancelamento de exceção revalida módulo antes de buscar ou alterar alvo', async () => {
    const tx = { $queryRaw: jest.fn().mockResolvedValue([{ modulo_ponto: false }]), jornadaExcecao: { findFirst: jest.fn(), updateMany: jest.fn() } };
    const service = new JornadaExcecoesService({ $transaction: (fn: (value: typeof tx) => unknown) => fn(tx) } as any);
    await expect(service.cancelar(3, actor.id, 5, actor)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.jornadaExcecao.findFirst).not.toHaveBeenCalled();
    expect(tx.jornadaExcecao.updateMany).not.toHaveBeenCalled();
  });

  for (const [name, Service, model] of [
    ['escala', EscalaService, 'escalaTrabalho'],
    ['exceção', JornadaExcecoesService, 'jornadaExcecao'],
  ] as const) {
    it(`${name}: nega módulo desligado sem ler registros`, async () => {
      const findMany = jest.fn();
      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([{ modulo_ponto: false }]),
        [model]: { findMany },
      };
      const prisma = { $transaction: jest.fn((fn: (value: typeof tx) => unknown) => fn(tx)) };
      const service = new Service(prisma as any);
      await expect((service.listar as any)(3, 12, actor)).rejects.toBeInstanceOf(ForbiddenException);
      expect(findMany).not.toHaveBeenCalled();
    });
    it(`${name}: mantém leitura no mesmo transaction client após autorização`, async () => {
      const events: string[] = [];
      const findMany = jest.fn().mockImplementation(async () => { events.push('read'); return []; });
      const tx = {
        $queryRaw: jest.fn().mockImplementation(async (...args: unknown[]) => { const sql = String((args[0] as TemplateStringsArray)[0]); events.push(sql.includes('modulo_ponto') ? 'module' : 'grant'); return sql.includes('modulo_ponto') ? [{ modulo_ponto: true }] : [{ cargo_id: 4, id: 12, escopo: 'TODOS', alvo_id: null }]; }),
        [model]: { findMany },
      };
      const prisma = { $transaction: jest.fn((fn: (value: typeof tx) => unknown) => fn(tx)) };
      const service = new Service(prisma as any);
      await (service.listar as any)(3, 12, actor);
      expect(events[0]).toBe('module');
      expect(events.at(-1)).toBe('read');
      expect(findMany).toHaveBeenCalledTimes(1);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });
  }
});
