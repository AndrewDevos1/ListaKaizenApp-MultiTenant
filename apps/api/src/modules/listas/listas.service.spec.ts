import { BadRequestException, ConflictException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { StatusSubmissao } from '@prisma/client';
import { ListasService } from './listas.service';

describe('ListasService', () => {
  const makeService = () => {
    const prisma = {
      usuario: {
        findMany: jest.fn(),
      },
      lista: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      area: {
        findFirst: jest.fn(),
      },
      listaColaborador: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      listaItemRef: {
        findMany: jest.fn(),
        update: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
      submissao: {
        create: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      item: {
        findFirst: jest.fn().mockResolvedValue({ id: 100 }),
      },
      $executeRaw: jest.fn(),
      $queryRaw: jest.fn().mockResolvedValue([]),
      $transaction: jest.fn(),
    } as any;
    prisma.$transaction.mockImplementation((cb: any) => cb(prisma));

    return { prisma, service: new ListasService(prisma, { notificarSubmissaoPendenteNaTransacao: jest.fn(), dispararSubmissaoPendente: jest.fn() } as any) };
  };

  it('deve validar se todos os itemRefIds pertencem a lista informada', async () => {
    const { prisma, service } = makeService();
    prisma.listaColaborador.findFirst.mockResolvedValue({ id: 1 });

    prisma.$queryRaw.mockResolvedValue([{ id: 10, quantidade_atual: 0 }]);

    await expect(
      service.atualizarEstoque(1, 99, {
        itens: [
          { itemRefId: 10, quantidadeAtual: 2 },
          { itemRefId: 11, quantidadeAtual: 3 },
        ],
      }, 7),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deve atualizar estoque de todos os itens validos', async () => {
    const { prisma, service } = makeService();
    prisma.listaColaborador.findFirst.mockResolvedValue({ id: 1 });

    prisma.$queryRaw.mockResolvedValue([{ id: 10, quantidade_atual: 0 }, { id: 11, quantidade_atual: 0 }]);
    prisma.listaItemRef.update
      .mockResolvedValueOnce({ id: 10, quantidadeAtual: 2 })
      .mockResolvedValueOnce({ id: 11, quantidadeAtual: 3 });

    const result = await service.atualizarEstoque(1, 99, {
      itens: [
        { itemRefId: 10, quantidadeAtual: 2 },
        { itemRefId: 11, quantidadeAtual: 3 },
      ],
    }, 7);

    expect(prisma.listaItemRef.update).toHaveBeenCalledTimes(2);
    expect(result).toHaveLength(2);
  });

  it('recusa concluir contagem quando quantidade submetida exige fardo', async () => {
    const { prisma, service } = makeService();
    prisma.listaColaborador.findFirst.mockResolvedValue({ id: 1 });
    prisma.listaItemRef.findMany.mockResolvedValue([{ id: 10, itemId: 100, quantidadeMinima: 10, quantidadeAtual: 12, usaThreshold: true, qtdFardo: 6, item: { nome: 'Arroz', unidadeMedida: 'KG' } }]);
    prisma.submissao.findFirst.mockResolvedValue(null);

    await expect(service.concluirContagem(1, 99, 7, { itens: [{ itemRefId: 10, quantidadeAtual: 9 }] })).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(prisma.listaItemRef.update).not.toHaveBeenCalled();
    expect(prisma.submissao.create).not.toHaveBeenCalled();
  });

  it('conclui contagem sem compra, com comprovante e sem pedido', async () => {
    const { prisma, service } = makeService();
    prisma.listaColaborador.findFirst.mockResolvedValue({ id: 1 });
    prisma.listaItemRef.findMany.mockResolvedValue([{ id: 10, itemId: 100, quantidadeAtual: 12, quantidadeMinima: 10, usaThreshold: true, qtdFardo: 6, item: { nome: 'Arroz', unidadeMedida: 'KG' } }]);
    prisma.submissao.findFirst.mockResolvedValue(null);
    prisma.submissao.create.mockResolvedValue({ id: 77, status: 'CONCLUIDO_SEM_COMPRA', pedidos: [] });

    prisma.appLog = { create: jest.fn() };
    const result = await service.concluirContagem(1, 99, 7, { itens: [{ itemRefId: 10, quantidadeAtual: 12 }] });

    expect(result).toMatchObject({ id: 77, status: 'CONCLUIDO_SEM_COMPRA' });
    expect(prisma.submissao.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'CONCLUIDO_SEM_COMPRA' }),
    }));
    expect(prisma.submissao.create.mock.calls[0][0].data.pedidos).toBeUndefined();
  });

  it('deve filtrar minhas listas pelo restaurante do token', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findMany.mockResolvedValue([]);

    await service.getMinhasListas(7, 99);

    expect(prisma.lista.findMany).toHaveBeenCalledWith({
      where: {
        restauranteId: 99,
        deletado: false,
        colaboradores: { some: { usuarioId: 7 } },
      },
      include: {
        _count: { select: { itensRef: true } },
      },
      orderBy: { nome: 'asc' },
    });
  });

  it('deve bloquear vinculo de colaborador de outro restaurante', async () => {
    const { prisma, service } = makeService();
    jest.spyOn(service, 'findOne').mockResolvedValue({ id: 1 } as any);
    prisma.usuario.findMany.mockResolvedValue([]);

    await expect(service.addColaborador(1, 22, 99)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(prisma.listaColaborador.findUnique).not.toHaveBeenCalled();
    expect(prisma.listaColaborador.create).not.toHaveBeenCalled();
  });

  it('deve validar colaboradores antes de substituir atribuicoes da lista', async () => {
    const { prisma, service } = makeService();
    jest.spyOn(service, 'findOne').mockResolvedValue({ id: 1 } as any);
    prisma.usuario.findMany.mockResolvedValue([{ id: 10 }]);

    await expect(service.assign(1, [10, 11], 99)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(prisma.listaColaborador.deleteMany).not.toHaveBeenCalled();
    expect(prisma.listaColaborador.createMany).not.toHaveBeenCalled();
  });

  it('deve gerar submissao para item com threshold desativado usando regra padrao', async () => {
    const { prisma, service } = makeService();
    prisma.listaColaborador.findFirst.mockResolvedValue({ id: 1 });

    prisma.listaItemRef.findMany.mockResolvedValue([
      {
        id: 10,
        itemId: 100,
        quantidadeMinima: 10,
        quantidadeAtual: 0,
        usaThreshold: false,
      },
    ]);
    prisma.submissao.create.mockResolvedValue({
      id: 1,
      status: StatusSubmissao.PENDENTE,
      pedidos: [{ itemId: 100, qtdSolicitada: 10 }],
    });

    await service.submeterLista(1, 99, 7);

    expect(prisma.submissao.create).toHaveBeenCalledWith({
      data: {
        listaId: 1,
        usuarioId: 7,
        restauranteId: 99,
        status: StatusSubmissao.PENDENTE,
        pedidos: {
          create: [{ itemId: 100, qtdSolicitada: 10 }],
        },
      },
      include: {
        pedidos: {
          include: { item: true },
        },
      },
    });
  });

  it('deve submeter itens com e sem threshold', async () => {
    const { prisma, service } = makeService();
    prisma.listaColaborador.findFirst.mockResolvedValue({ id: 1 });

    prisma.listaItemRef.findMany.mockResolvedValue([
      {
        id: 10,
        itemId: 100,
        quantidadeMinima: 10,
        quantidadeAtual: 0,
        usaThreshold: false,
      },
      {
        id: 11,
        itemId: 101,
        quantidadeMinima: 10,
        quantidadeAtual: 2,
        usaThreshold: true,
      },
    ]);
    prisma.submissao.create.mockResolvedValue({
      id: 1,
      status: StatusSubmissao.PENDENTE,
      pedidos: [
        { itemId: 100, qtdSolicitada: 10 },
        { itemId: 101, qtdSolicitada: 8 },
      ],
    });

    await service.submeterLista(1, 99, 7);

    expect(prisma.submissao.create).toHaveBeenCalledWith({
      data: {
        listaId: 1,
        usuarioId: 7,
        restauranteId: 99,
        status: StatusSubmissao.PENDENTE,
        pedidos: {
          create: [
            { itemId: 100, qtdSolicitada: 10 },
            { itemId: 101, qtdSolicitada: 8 },
          ],
        },
      },
      include: {
        pedidos: {
          include: { item: true },
        },
      },
    });
  });

  it('deve bloquear atualizacao de estoque para colaborador nao atribuido', async () => {
    const { prisma, service } = makeService();
    prisma.listaColaborador.findFirst.mockResolvedValue(null);

    await expect(
      service.atualizarEstoque(1, 99, {
        itens: [{ itemRefId: 10, quantidadeAtual: 2 }],
      }, 7),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.listaItemRef.findMany).not.toHaveBeenCalled();
    expect(prisma.listaItemRef.update).not.toHaveBeenCalled();
  });

  it('deve bloquear submissao para colaborador nao atribuido', async () => {
    const { prisma, service } = makeService();
    prisma.listaColaborador.findFirst.mockResolvedValue(null);

    await expect(service.submeterLista(1, 99, 7)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(prisma.listaItemRef.findMany).not.toHaveBeenCalled();
    expect(prisma.submissao.create).not.toHaveBeenCalled();
  });

  it('deve usar qtdFardo quando threshold estiver ativo e item abaixo do minimo', async () => {
    const { prisma, service } = makeService();
    prisma.listaColaborador.findFirst.mockResolvedValue({ id: 1 });

    prisma.listaItemRef.findMany.mockResolvedValue([
      {
        id: 11,
        itemId: 101,
        quantidadeMinima: 10,
        quantidadeAtual: 2,
        usaThreshold: true,
        qtdFardo: 20,
      },
    ]);
    prisma.submissao.create.mockResolvedValue({
      id: 1,
      status: StatusSubmissao.PENDENTE,
      pedidos: [{ itemId: 101, qtdSolicitada: 20 }],
    });

    await service.submeterLista(1, 99, 7);

    expect(prisma.submissao.create).toHaveBeenCalledWith({
      data: {
        listaId: 1,
        usuarioId: 7,
        restauranteId: 99,
        status: StatusSubmissao.PENDENTE,
        pedidos: {
          create: [{ itemId: 101, qtdSolicitada: 20 }],
        },
      },
      include: {
        pedidos: {
          include: { item: true },
        },
      },
    });
  });

  it('addItemRef recusa item de outro restaurante sem criar vínculo', async () => {
    const { prisma, service } = makeService();
    jest.spyOn(service, 'findOne').mockResolvedValue({ id: 1 } as any);
    prisma.item.findFirst.mockResolvedValue(null);
    prisma.listaItemRef.findUnique = jest.fn();
    prisma.listaItemRef.create = jest.fn();

    await expect(service.addItemRef(1, 555, 3, 99)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.item.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 555, restauranteId: 99 } }),
    );
    expect(prisma.listaItemRef.create).not.toHaveBeenCalled();
  });

  it('move preserva estado e mantém duplicata na origem', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findFirst
      .mockResolvedValueOnce({ id: 1, restauranteId: 7, nome: 'Origem' })
      .mockResolvedValueOnce({ id: 2, restauranteId: 7, nome: 'Destino' });
    prisma.listaItemRef.findMany.mockResolvedValue([
      { id: 11, itemId: 101, quantidadeAtual: 4, quantidadeMinima: 9, usaThreshold: false, qtdFardo: 12, item: { nome: 'A' } },
      { id: 12, itemId: 102, quantidadeAtual: 2, quantidadeMinima: 8, usaThreshold: true, qtdFardo: null, item: { nome: 'B' } },
    ]);
    prisma.listaItemRef.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 91 });
    prisma.listaItemRef.create.mockResolvedValue({ id: 99 });
    prisma.listaItemRef.deleteMany.mockResolvedValue({ count: 1 });

    await expect(service.moveItems(1, { itemRefIds: [11, 12], listaDestinoId: 2 }, 7)).resolves.toEqual({
      message: '1 item(ns) movido(s) com sucesso. 1 item(ns) ignorado(s) por já existirem',
      itens_movidos: 1,
      itens_ignorados: 1,
      itens_ignorados_lista: ['B'],
      lista_destino_id: 2,
      lista_destino_nome: 'Destino',
    });
    expect(prisma.listaItemRef.create).toHaveBeenCalledWith({ data: {
      listaId: 2, itemId: 101, quantidadeAtual: 4, quantidadeMinima: 9, usaThreshold: false, qtdFardo: 12,
    } });
    expect(prisma.listaItemRef.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [11] }, listaId: 1 } });
  });

  it('copy rejeita mesma origem e destino antes de escrever', async () => {
    const { prisma, service } = makeService();
    await expect(service.copyItems(1, { itemRefIds: [11], listaDestinoId: 1 }, 7)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('copy rejeita lista destino de outro tenant atomicamente', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findFirst
      .mockResolvedValueOnce({ id: 1, restauranteId: 7, nome: 'Origem' })
      .mockResolvedValueOnce(null);

    await expect(service.copyItems(1, { itemRefIds: [11], listaDestinoId: 2 }, 7)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.listaItemRef.create).not.toHaveBeenCalled();
  });

  it('copy rejeita IDs de refs duplicados antes de criar destino', async () => {
    const { prisma, service } = makeService();

    await expect(service.copyItems(1, { itemRefIds: [11, 11], nomeNovaLista: 'Destino' }, 7)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('copy adquire locks por itemId ascendente independente da ordem pedida ou retornada', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findFirst
      .mockResolvedValueOnce({ id: 1, restauranteId: 7, nome: 'Origem' })
      .mockResolvedValueOnce({ id: 2, restauranteId: 7, nome: 'Destino' });
    prisma.listaItemRef.findMany.mockResolvedValue([
      { id: 12, itemId: 202, quantidadeAtual: 2, quantidadeMinima: 8, usaThreshold: true, qtdFardo: null, item: { nome: 'B' } },
      { id: 11, itemId: 101, quantidadeAtual: 4, quantidadeMinima: 9, usaThreshold: false, qtdFardo: 12, item: { nome: 'A' } },
    ]);
    prisma.listaItemRef.findUnique.mockResolvedValue({ id: 91 });

    await service.copyItems(1, { itemRefIds: [12, 11], listaDestinoId: 2 }, 7);

    expect(prisma.$executeRaw.mock.calls.map(([, , itemId]: any[]) => itemId)).toEqual([101, 202]);
  });

  it('move trava origem/ref ordenado antes de qualquer leitura ou criação', async () => {
    const { prisma, service } = makeService();
    const eventos: string[] = [];
    prisma.$executeRaw.mockImplementation((_: TemplateStringsArray, ...valores: number[]) => {
      eventos.push(`lock:${valores.join(':')}`);
    });
    prisma.lista.findFirst.mockImplementation(() => {
      eventos.push('leitura');
      return Promise.resolve({ id: eventos.filter((e) => e === 'leitura').length === 1 ? 1 : 2, restauranteId: 7, nome: 'Lista' });
    });
    prisma.listaItemRef.findMany.mockResolvedValue([
      { id: 12, itemId: 202, quantidadeAtual: 2, quantidadeMinima: 8, usaThreshold: true, qtdFardo: null, item: { nome: 'B' } },
      { id: 11, itemId: 101, quantidadeAtual: 4, quantidadeMinima: 9, usaThreshold: false, qtdFardo: 12, item: { nome: 'A' } },
    ]);
    prisma.listaItemRef.findUnique.mockResolvedValue({ id: 91 });

    await service.moveItems(1, { itemRefIds: [12, 11], listaDestinoId: 2 }, 7);

    expect(eventos.slice(0, 4)).toEqual(['lock:4294967307', 'lock:4294967308', 'leitura', 'leitura']);
  });

  it('copy serializa concorrência por destino e item antes de consultar/criar', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findFirst
      .mockResolvedValueOnce({ id: 1, restauranteId: 7, nome: 'Origem' })
      .mockResolvedValueOnce({ id: 2, restauranteId: 7, nome: 'Destino' });
    prisma.listaItemRef.findMany.mockResolvedValue([
      { id: 11, itemId: 101, quantidadeAtual: 4, quantidadeMinima: 9, usaThreshold: false, qtdFardo: 12, item: { nome: 'A' } },
    ]);
    prisma.listaItemRef.findUnique.mockResolvedValue({ id: 91 });

    await expect(service.moveItems(1, { itemRefIds: [11], listaDestinoId: 2 }, 7)).resolves.toMatchObject({
      itens_movidos: 0,
      itens_ignorados: 1,
      itens_ignorados_lista: ['A'],
    });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
    expect(prisma.listaItemRef.create).not.toHaveBeenCalled();
    expect(prisma.listaItemRef.deleteMany).not.toHaveBeenCalled();
  });

  it('copy para nova lista preserva todo estado da ref e resposta', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findFirst.mockResolvedValueOnce({ id: 1, restauranteId: 7, nome: 'Origem' });
    prisma.lista.create.mockResolvedValue({ id: 2, restauranteId: 7, nome: 'Nova' });
    prisma.listaItemRef.findMany.mockResolvedValue([
      { id: 11, itemId: 101, quantidadeAtual: 4, quantidadeMinima: 9, usaThreshold: false, qtdFardo: 12, item: { nome: 'A' } },
    ]);
    prisma.listaItemRef.findUnique.mockResolvedValue(null);

    await expect(service.copyItems(1, { itemRefIds: [11], nomeNovaLista: 'Nova' }, 7)).resolves.toEqual({
      message: '1 item(ns) copiado(s) com sucesso',
      itens_copiados: 1,
      itens_ignorados: 0,
      itens_ignorados_lista: [],
      lista_destino_id: 2,
      lista_destino_nome: 'Nova',
    });
    expect(prisma.listaItemRef.create).toHaveBeenCalledWith({ data: {
      listaId: 2, itemId: 101, quantidadeAtual: 4, quantidadeMinima: 9, usaThreshold: false, qtdFardo: 12,
    } });
  });

  it('copy para nova lista rejeita área de outro tenant antes de criar lista', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findFirst.mockResolvedValueOnce({ id: 1, restauranteId: 7, nome: 'Origem' });
    prisma.area.findFirst.mockResolvedValue(null);

    await expect(service.copyItems(1, { itemRefIds: [11], nomeNovaLista: 'Nova', areaId: 9 }, 7)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.lista.create).not.toHaveBeenCalled();
  });

  it('copy rejeita refs ausentes da origem antes de escrever', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findFirst
      .mockResolvedValueOnce({ id: 1, restauranteId: 7, nome: 'Origem' })
      .mockResolvedValueOnce({ id: 2, restauranteId: 7, nome: 'Destino' });
    prisma.listaItemRef.findMany.mockResolvedValue([]);

    await expect(service.copyItems(1, { itemRefIds: [11], listaDestinoId: 2 }, 7)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.listaItemRef.create).not.toHaveBeenCalled();
  });


  it('CSV v2 exporta RFC4180', async () => {
    const { prisma, service } = makeService();
    jest.spyOn(service, 'findOne').mockResolvedValue({ id: 1 } as any);
    prisma.listaItemRef.findMany.mockResolvedValue([{ quantidadeAtual: 2, quantidadeMinima: 3, item: { nome: 'A, "B"', unidadeMedida: 'kg' } }]);
    await expect(service.exportCsv(1, 7)).resolves.toEqual({ csv: 'nome,unidade,quantidade_atual,quantidade_minima\r\n"A, ""B""",kg,2,3' });
  });

  it('CSV exportado normaliza quebra de linha interna para CRLF', async () => {
    const { prisma, service } = makeService();
    jest.spyOn(service, 'findOne').mockResolvedValue({ id: 1 } as any);
    prisma.listaItemRef.findMany.mockResolvedValue([{ quantidadeAtual: 2, quantidadeMinima: 3, item: { nome: 'A\nB', unidadeMedida: 'kg' } }]);

    await expect(service.exportCsv(1, 7)).resolves.toEqual({
      csv: 'nome,unidade,quantidade_atual,quantidade_minima\r\n"A\r\nB",kg,2,3',
    });
  });

  it('CSV replace bloqueia lista validada dentro da transação antes de remover refs', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findFirst.mockResolvedValue({ id: 1 });
    prisma.listaItemRef.deleteMany.mockResolvedValue({ count: 1 });
    prisma.listaItemRef.create.mockResolvedValue({ id: 1 });

    await service.importFromCsv(1, 'nome,unidade,quantidade_minima\nArroz,kg,1', 7, 'replace');

    const lock = prisma.$executeRaw.mock.invocationCallOrder[0];
    const remove = prisma.listaItemRef.deleteMany.mock.invocationCallOrder[0];
    expect(lock).toBeLessThan(remove);
    expect(String(prisma.$executeRaw.mock.calls[0][0])).toContain('hashtextextended');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('submeterLista recusa nova submissão enquanto há PENDENTE da mesma lista/usuário', async () => {
    const { prisma, service } = makeService();
    prisma.listaColaborador.findFirst.mockResolvedValue({ id: 1 });
    prisma.listaItemRef.findMany.mockResolvedValue([
      { id: 10, itemId: 100, quantidadeMinima: 10, quantidadeAtual: 0, usaThreshold: false },
    ]);
    prisma.submissao.findFirst.mockResolvedValue({ id: 5 });

    await expect(service.submeterLista(1, 99, 7)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.submissao.create).not.toHaveBeenCalled();
  });
  it('vincula sublista elegível sem alterar itens, saldo ou colaboradores', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findMany.mockResolvedValue([
      { id: 1, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
      { id: 2, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
    ]);
    prisma.lista.update.mockResolvedValue({ id: 2, listaPaiId: 1 });
    await expect(service.vincularSublista(1, 2, 99)).resolves.toEqual({
      id: 2,
      listaPaiId: 1,
    });
    expect(prisma.lista.update).toHaveBeenCalledWith({
      where: { id: 2 },
      data: { listaPaiId: 1 },
    });
  });

  it('bloqueia auto vínculo e encadeamento de sublistas', async () => {
    const { prisma, service } = makeService();
    await expect(service.vincularSublista(1, 1, 99)).rejects.toBeInstanceOf(
      ConflictException,
    );
    prisma.lista.findMany.mockResolvedValue([
      { id: 1, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
      { id: 2, listaPaiId: 8, grupoId: null, _count: { sublistas: 0 } },
    ]);
    await expect(service.vincularSublista(1, 2, 99)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('bloqueia vínculo cross-tenant e preserva grupos independentes', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findMany.mockResolvedValue([
      { id: 1, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
    ]);
    await expect(service.vincularSublista(1, 2, 99)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.lista.update).not.toHaveBeenCalled();
    prisma.lista.findMany.mockResolvedValue([
      { id: 1, listaPaiId: null, grupoId: 9, _count: { sublistas: 0 } },
      { id: 2, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
    ]);
    await expect(service.vincularSublista(1, 2, 99)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('troca lista mãe dentro da transação após travar e revalidar listas', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findMany.mockResolvedValue([
      { id: 1, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
      { id: 2, listaPaiId: 8, grupoId: null, _count: { sublistas: 0 } },
    ]);
    prisma.lista.update.mockResolvedValue({ id: 2, listaPaiId: 1 });

    await expect(service.atualizarListaPai(2, 1, 99)).resolves.toEqual({ id: 2, listaPaiId: 1 });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
    expect(prisma.lista.update).toHaveBeenCalledWith({ where: { id: 2 }, data: { listaPaiId: 1 } });
  });

  it('desvincula somente a relação pai preservando a sublista', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findMany.mockResolvedValue([
      { id: 1, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
      { id: 2, listaPaiId: 1, grupoId: null, _count: { sublistas: 0 } },
    ]);
    prisma.lista.update.mockResolvedValue({ id: 2, listaPaiId: null });
    await expect(service.desvincularSublista(1, 2, 99)).resolves.toEqual({
      id: 2,
      listaPaiId: null,
    });
    expect(prisma.lista.update).toHaveBeenCalledWith({
      where: { id: 2 },
      data: { listaPaiId: null },
    });
  });

  it('não desvincula relação reassociada após travar sublista e mãe esperada', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findMany.mockResolvedValue([
      { id: 1, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
      { id: 2, listaPaiId: 3, grupoId: null, _count: { sublistas: 0 } },
    ]);

    await expect(service.desvincularSublista(1, 2, 99)).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
    expect(prisma.lista.update).not.toHaveBeenCalled();
  });

  it('atualiza atributos e hierarquia na mesma transação', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findMany.mockResolvedValue([
      { id: 1, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
      { id: 2, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
    ]);
    prisma.lista.update.mockResolvedValue({ id: 2, nome: 'Renomeada', listaPaiId: 1 });

    await expect(service.update(2, { nome: 'Renomeada', listaPaiId: 1 }, 99)).resolves.toMatchObject({
      id: 2,
      nome: 'Renomeada',
      listaPaiId: 1,
    });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.lista.update).toHaveBeenCalledWith({
      where: { id: 2 },
      data: { nome: 'Renomeada', listaPaiId: 1 },
    });
  });

  it('rejeita atualizar atributos quando a nova mãe é inválida sem persistir nada', async () => {
    const { prisma, service } = makeService();
    prisma.lista.findMany.mockResolvedValue([
      { id: 1, listaPaiId: null, grupoId: 8, _count: { sublistas: 0 } },
      { id: 2, listaPaiId: null, grupoId: null, _count: { sublistas: 0 } },
    ]);

    await expect(service.update(2, { nome: 'Não persiste', listaPaiId: 1 }, 99)).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.lista.update).not.toHaveBeenCalled();
  });
});
