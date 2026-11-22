import { ConflictException } from '@nestjs/common';
import { StatusPedido, StatusSubmissao } from '@prisma/client';
import { randomUUID } from 'crypto';
import { SubmissoesService } from './submissoes.service';

describe('SubmissoesService merge WhatsApp', () => {
  const criar = () => {
    let mesclagem: any = null;
    const submissions = [1, 2, 3].map((id) => ({
      id,
      status: StatusSubmissao.APROVADO,
      arquivada: false,
      canceladaEm: null,
      usuario: { nome: `Colaborador ${id}` },
      lista: { id, nome: `Lista ${id}` },
      pedidos: [{ status: StatusPedido.APROVADO, itemId: id, qtdSolicitada: id, item: { id, nome: `Item ${id}`, unidadeMedida: 'UN' } }],
    }));
    const tx: any = {
      $queryRaw: jest.fn().mockImplementation(() => Promise.resolve([{ id: 1 }])),
      $executeRaw: jest.fn().mockResolvedValue(1),
      submissao: { findMany: jest.fn().mockImplementation(({ where }: any) => Promise.resolve(submissions.filter((s) => where.id.in.includes(s.id)))) },
      mesclagemSubmissao: {
        findFirst: jest.fn().mockImplementation(() => Promise.resolve(mesclagem)),
        create: jest.fn().mockImplementation(({ data }: any) => {
          mesclagem = { id: 1, ...data, participantes: data.participantes.create };
          return Promise.resolve(mesclagem);
        }),
      },
      appLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = { $transaction: jest.fn((fn: any) => fn(tx)) };
    return { service: new SubmissoesService(prisma, {} as any), tx };
  };

  it('rejeita reutilização da chave com seleção e título diferentes sem criar outra mesclagem', async () => {
    const { service, tx } = criar();
    const key = randomUUID();
    await service.mergeWhatsApp([1, 2], 9, 7, 'Pedido semanal', key);

    await expect(service.mergeWhatsApp([1, 3], 9, 7, 'Pedido urgente', key)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.mesclagemSubmissao.create).toHaveBeenCalledTimes(1);
  });

  it('reproduz a mesma mesclagem para IDs reordenados e título normalizado', async () => {
    const { service, tx } = criar();
    const key = randomUUID();
    const created = await service.mergeWhatsApp([2, 1], 9, 7, '  Pedido   semanal  ', key);
    const replay = await service.mergeWhatsApp([1, 2], 9, 7, 'Pedido semanal', key);

    expect(replay).toEqual({ id: created.id, texto: created.texto, replay: true });
    expect(tx.mesclagemSubmissao.create).toHaveBeenCalledTimes(1);
  });
});
