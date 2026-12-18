import { ForbiddenException } from '@nestjs/common';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import { EntregasEpiController } from './entregas-epi.controller';
import { EntregasEpiService } from './entregas-epi.service';

describe('leitura EPI delegada', () => {
  const tx = { $queryRaw: jest.fn(), entregaEpi: { findFirst: jest.fn(), findMany: jest.fn() } } as any;
  const prisma = { $transaction: jest.fn(async (fn) => fn(tx)) } as any;
  const service = new EntregasEpiService(prisma, {} as any);
  const ator = { id: 11, role: 'COLLABORATOR', restauranteId: 3 };
  beforeEach(() => { jest.resetAllMocks(); prisma.$transaction.mockImplementation(async (fn: any) => fn(tx)); });

  it('expõe somente GET de destinatário explícito', () => {
    for (const [name, path] of [['listarDelegadas', 'admin/entregas-epi/funcionarios/:funcionarioId'], ['detalheDelegado', 'admin/entregas-epi/funcionarios/:funcionarioId/:id']] as const) {
      const method = (EntregasEpiController.prototype as any)[name];
      expect(Reflect.getMetadata(PATH_METADATA, method)).toBe(path);
      expect(Reflect.getMetadata(METHOD_METADATA, method)).toBe(RequestMethod.GET);
      expect(Reflect.getMetadata(ROLES_KEY, method)).toEqual(['COLLABORATOR']);
    }
  });

  it('mantém bloqueio até a leitura e vincula entrega ao alvo', async () => {
    tx.$queryRaw.mockResolvedValueOnce([{ modulo_almoxarifado_epi: true, ativo: true }]).mockResolvedValueOnce([{ cargo_id: 5 }]).mockResolvedValueOnce([{ id: 22 }]).mockResolvedValueOnce([{ id: 5 }]).mockResolvedValueOnce([{ escopo: 'FUNCIONARIO', alvo_id: 22 }]).mockResolvedValueOnce([]);
    tx.entregaEpi.findFirst.mockResolvedValue({ id: 91, funcionarioId: 22 });
    await expect(service.detalheDelegado(3, ator, 91, 22)).resolves.toMatchObject({ id: 91 });
    expect(tx.entregaEpi.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 91, restauranteId: 3, funcionarioId: 22 } }));
    expect(tx.$queryRaw.mock.calls.map(([sql]: any[]) => sql.strings.join('?')).join(' ')).toMatch(/FOR SHARE/);
  });

  it('projeta apenas dados operacionais sem termos, valores nem chaves', async () => {
    tx.$queryRaw.mockResolvedValueOnce([{ modulo_almoxarifado_epi: true, ativo: true }]).mockResolvedValueOnce([{ cargo_id: 5 }]).mockResolvedValueOnce([{ id: 22 }]).mockResolvedValueOnce([{ id: 5 }]).mockResolvedValueOnce([{ escopo: 'FUNCIONARIO', alvo_id: 22 }]).mockResolvedValueOnce([]);
    tx.entregaEpi.findMany.mockResolvedValue([]);
    await service.listarDelegado(3, ator, 22);
    const query = tx.entregaEpi.findMany.mock.calls[0][0];
    expect(query.include).toBeUndefined();
    expect(query.select.aceiteTermo).toBeUndefined();
    expect(query.select.chaveIdempotencia).toBeUndefined();
    expect(query.select.itens.select.valorReferenciaSnapshot).toBeUndefined();
    expect(query.select.custodias.select.valorReferenciaSnapshot).toBeUndefined();
    expect(query.select.eventos).toBeUndefined();
  });

  it('nega restaurante desativado dentro da transação sem consultar conteúdo', async () => {
    tx.$queryRaw.mockResolvedValueOnce([{ modulo_almoxarifado_epi: true, ativo: false }]).mockResolvedValueOnce([{ cargo_id: 5 }]).mockResolvedValueOnce([{ id: 22 }]).mockResolvedValueOnce([{ id: 5 }]).mockResolvedValueOnce([{ escopo: 'FUNCIONARIO', alvo_id: 22 }]).mockResolvedValueOnce([]);
    tx.entregaEpi.findMany.mockResolvedValue([]);
    await expect(service.listarDelegado(3, ator, 22)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.entregaEpi.findMany).not.toHaveBeenCalled();
  });

  it('nega módulo desligado dentro da transação sem consultar conteúdo', async () => {
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(service.listarDelegado(3, ator, 22)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.$queryRaw.mock.calls[0][0].strings.join('?')).toMatch(/restaurantes.*FOR SHARE/s);
    expect(tx.entregaEpi.findMany).not.toHaveBeenCalled();
  });

  it('não consulta conteúdo após negação e rejeita personificação', async () => {
    tx.$queryRaw.mockResolvedValue([]);
    await expect(service.listarDelegado(3, ator, 22)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.listarDelegado(3, { ...ator, impersonating: true }, 22)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.entregaEpi.findMany).not.toHaveBeenCalled();
  });
});
