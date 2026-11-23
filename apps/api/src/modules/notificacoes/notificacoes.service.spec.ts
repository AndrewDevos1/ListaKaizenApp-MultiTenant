import { TipoNotificacao } from '@prisma/client';
import { NotificacoesService } from './notificacoes.service';

describe('NotificacoesService', () => {
  const makeService = () => {
    const prisma = {
      usuario: { findFirst: jest.fn() },
      notificacao: { findMany: jest.fn(), count: jest.fn() },
      $transaction: jest.fn(),
    } as any;
    const push = { sendToUser: jest.fn().mockResolvedValue(undefined) };
    return { prisma, push, service: new NotificacoesService(prisma, push as any) };
  };

  it('envia push pós-commit da submissão ao destino autorizado sem propagar falha', async () => {
    const { service, push } = makeService();
    await expect(service.dispararSubmissaoPendente([{ usuarioId: 7, submissaoId: 42 }])).resolves.toBeUndefined();
    expect(push.sendToUser).toHaveBeenCalledWith(7, {
      title: 'Nova submissão',
      body: 'Nova submissão #42 pendente de aprovação.',
      url: '/admin/submissoes/42',
    });
  });

  it('oculta submissões pendentes após perda de ADMIN, preservando notificação normal', async () => {
    const { service, prisma } = makeService();
    prisma.usuario.findFirst.mockResolvedValue(null);
    prisma.notificacao.findMany.mockResolvedValue([]);
    prisma.notificacao.count.mockResolvedValue(1);
    prisma.$transaction.mockImplementation(async (queries: Promise<unknown>[]) => Promise.all(queries));

    await service.findAll(7, 3, undefined, 20);

    expect(prisma.notificacao.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ NOT: { tipo: TipoNotificacao.SUBMISSAO_PENDENTE } }),
    }));
  });

  it('pagina por cursor criadoEm/id sem skip', async () => {
    const { service, prisma } = makeService();
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    const criadoEm = new Date('2026-11-22T12:00:00.000Z');
    prisma.notificacao.findMany.mockResolvedValue([{ id: 9, criadoEm }, { id: 8, criadoEm }, { id: 7, criadoEm }]);
    prisma.notificacao.count.mockResolvedValue(3);
    prisma.$transaction.mockImplementation(async (queries: Promise<unknown>[]) => Promise.all(queries));

    const result = await service.findAll(7, 3, undefined, 2);

    expect(prisma.notificacao.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 3 }));
    expect(prisma.notificacao.findMany.mock.calls[0][0]).not.toHaveProperty('skip');
    expect(result.data.map((item: { id: number }) => item.id)).toEqual([9, 8]);
    expect(result.nextCursor).toBeTruthy();
  });
});
