import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { StatusListaRapida } from '@prisma/client';
import { ListasRapidasService } from './listas-rapidas.service';

describe('ListasRapidasService', () => {
  const makeService = () => {
    const prisma = {
      item: {
        findMany: jest.fn(),
      },
      listaRapida: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
      },
      listaRapidaItem: {
        findFirst: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        deleteMany: jest.fn(),
      },
    } as any;
    prisma.$queryRaw = jest.fn();
    prisma.listaRapida.findFirst.mockImplementation(({ where }: any) => Promise.resolve({
      id: where.id ?? 1, restauranteId: where.restauranteId ?? 10,
      usuarioId: where.usuarioId ?? 123, status: StatusListaRapida.RASCUNHO,
    }));
    prisma.$transaction = jest.fn((callback) => callback(prisma));

    const notificacoes = { criarNaTransacao: jest.fn() };
    return { prisma, notificacoes, service: new ListasRapidasService(prisma, notificacoes as any) };
  };

  it('deve bloquear create de lista rapida com item de outro restaurante', async () => {
    const { prisma, service } = makeService();
    prisma.item.findMany.mockResolvedValue([]);

    await expect(
      service.create(10, 123, {
        nome: 'Lista invalida',
        itens: [{ nome: 'Tomate', itemId: 999 }],
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.listaRapida.create).not.toHaveBeenCalled();
  });

  it('deve bloquear addItem com item de outro restaurante', async () => {
    const { prisma, service } = makeService();

    prisma.listaRapida.findFirst.mockResolvedValue({
      id: 1,
      restauranteId: 10,
      usuarioId: 123,
      status: StatusListaRapida.RASCUNHO,
    });
    prisma.item.findMany.mockResolvedValue([]);

    await expect(
      service.addItem(1, 10, 123, {
        nome: 'Cebola',
        itemId: 999,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.listaRapidaItem.create).not.toHaveBeenCalled();
  });

  it('deve bloquear updateItem com item de outro restaurante', async () => {
    const { prisma, service } = makeService();

    prisma.listaRapidaItem.findFirst.mockResolvedValue({
      id: 55,
      listaRapidaId: 1,
    });
    prisma.item.findMany.mockResolvedValue([]);

    await expect(
      service.updateItem(55, 10, {
        itemId: 999,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.listaRapidaItem.update).not.toHaveBeenCalled();
  });

  it('deve bloquear submissao quando usuario nao e dono da lista', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapida.findFirst.mockResolvedValue({
      id: 1,
      restauranteId: 10,
      usuarioId: 999,
      status: StatusListaRapida.RASCUNHO,
    });

    await expect(service.submeter(1, 123, 10)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('deve bloquear submissao quando lista nao esta em RASCUNHO', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapida.findFirst.mockResolvedValue({
      id: 1,
      restauranteId: 10,
      usuarioId: 123,
      status: StatusListaRapida.PENDENTE,
    });

    await expect(service.submeter(1, 123, 10)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('deve bloquear submissao de lista sem itens', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapida.findFirst.mockResolvedValue({
      id: 1,
      restauranteId: 10,
      usuarioId: 123,
      status: StatusListaRapida.RASCUNHO,
    });
    prisma.listaRapidaItem.count.mockResolvedValue(0);

    await expect(service.submeter(1, 123, 10)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('não expõe detalhe de lista de outro colaborador', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapida.findFirst.mockResolvedValue(null);

    await expect(service.findOneByColaborador(1, 123, 10)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.listaRapida.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 1, restauranteId: 10, usuarioId: 123 } }),
    );
  });

  it('não adiciona item em lista de outro colaborador', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapida.findFirst.mockResolvedValue(null);

    await expect(service.addItem(1, 10, 123, { nome: 'Tomate' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.listaRapidaItem.create).not.toHaveBeenCalled();
  });

  it('edita e remove apenas item do rascunho próprio', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapidaItem.findFirst.mockResolvedValue({
      id: 9,
      listaRapida: { usuarioId: 123, status: StatusListaRapida.RASCUNHO },
    });
    prisma.listaRapidaItem.update.mockResolvedValue({ id: 9, prioridade: 'urgente' });
    prisma.listaRapidaItem.delete.mockResolvedValue({ id: 9 });

    await service.updateItemByColaborador(9, 10, 123, { prioridade: 'urgente', observacao: 'Hoje' });
    await service.removeItemByColaborador(9, 10, 123);

    expect(prisma.listaRapidaItem.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { prioridade: 'urgente', observacao: 'Hoje' },
    }));
    expect(prisma.listaRapidaItem.delete).toHaveBeenCalledWith({ where: { id: 9 } });
  });

  it('não permite editar item fora de RASCUNHO', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapidaItem.findFirst.mockResolvedValue({ id: 9, listaRapidaId: 1 });
    prisma.listaRapida.findFirst.mockResolvedValue({
      id: 1, restauranteId: 10, usuarioId: 123, status: StatusListaRapida.PENDENTE,
    });

    await expect(service.updateItemByColaborador(9, 10, 123, { prioridade: 'urgente' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.listaRapidaItem.update).not.toHaveBeenCalled();
  });

  it('gera texto de compartilhamento do estado persistido próprio', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapida.findFirst.mockResolvedValue({
      id: 1, nome: 'Compra', usuarioId: 123, restauranteId: 10,
      itens: [{ nome: 'Tomate', quantidade: 2, unidade: 'kg', prioridade: 'urgente' }],
    });

    const result = await service.share(1, 123, 10);
    expect(result.texto).toContain('Compra');
    expect(result.texto).toContain('Tomate — 2 kg — urgente');
  });

  it('exclui itens e rascunho próprio atomicamente', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapida.findFirst.mockResolvedValue({
      id: 1, restauranteId: 10, usuarioId: 123, status: StatusListaRapida.RASCUNHO,
    });
    prisma.listaRapidaItem.deleteMany.mockResolvedValue({ count: 2 });
    prisma.listaRapida.delete.mockResolvedValue({ id: 1 });

    await service.deleteByColaborador(1, 123, 10);

    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.listaRapidaItem.deleteMany).toHaveBeenCalledWith({ where: { listaRapidaId: 1 } });
    expect(prisma.listaRapida.delete).toHaveBeenCalledWith({ where: { id: 1 } });
  });

  it('persiste notificação ao autor na mesma transação da decisão', async () => {
    const { prisma, notificacoes, service } = makeService();
    prisma.listaRapida.findFirst.mockResolvedValue({ id: 1, restauranteId: 10, usuarioId: 123, status: StatusListaRapida.PENDENTE });
    prisma.listaRapida.update.mockResolvedValue({ id: 1, status: StatusListaRapida.APROVADO, itens: [] });

    await service.aprovar(1, 10, 7, 'Ok');

    expect(notificacoes.criarNaTransacao).toHaveBeenCalledWith(prisma, expect.objectContaining({
      usuarioId: 123, restauranteId: 10, tipo: 'LISTA_RAPIDA_APROVADA', referenciaId: 1,
      deepLink: '/collaborator/listas-rapidas/1',
    }));
  });

  it('preserva decisão e resposta ao arquivar e restaurar', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapida.findFirst.mockResolvedValueOnce({ id: 1, restauranteId: 10, status: StatusListaRapida.APROVADO });
    prisma.listaRapida.update.mockResolvedValue({ id: 1, status: StatusListaRapida.ARQUIVADO, statusAnteriorArquivamento: StatusListaRapida.APROVADO });
    await service.arquivar(1, 10, 7);
    expect(prisma.listaRapida.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: StatusListaRapida.ARQUIVADO, statusAnteriorArquivamento: StatusListaRapida.APROVADO, arquivadoPorId: 7 }) }));
  });

  it('recusa edição administrativa após decisão', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapidaItem.findFirst.mockResolvedValue({ id: 9, listaRapidaId: 1 });
    prisma.listaRapida.findFirst.mockResolvedValue({ id: 1, restauranteId: 10, status: StatusListaRapida.APROVADO });
    await expect(service.updateItem(9, 10, { nome: 'X' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.listaRapidaItem.update).not.toHaveBeenCalled();
  });

  it('deve submeter lista valida e atualizar status para PENDENTE', async () => {
    const { prisma, service } = makeService();
    prisma.listaRapida.findFirst
      .mockResolvedValueOnce({
        id: 1, restauranteId: 10, usuarioId: 123, status: StatusListaRapida.RASCUNHO,
      })
      .mockResolvedValueOnce({
        id: 1, status: StatusListaRapida.PENDENTE, itens: [{ id: 1 }, { id: 2 }],
      });
    prisma.listaRapidaItem.count.mockResolvedValue(2);
    prisma.listaRapida.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.submeter(1, 123, 10);

    expect(prisma.listaRapida.updateMany).toHaveBeenCalledWith({
      where: { id: 1, restauranteId: 10, usuarioId: 123, status: StatusListaRapida.RASCUNHO },
      data: { status: StatusListaRapida.PENDENTE },
    });
    expect(result.status).toBe(StatusListaRapida.PENDENTE);
  });
});
