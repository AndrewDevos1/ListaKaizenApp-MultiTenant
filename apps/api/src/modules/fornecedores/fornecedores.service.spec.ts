import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { FornecedoresService } from './fornecedores.service';

function setup(opts: { listasValidas?: number[]; existente?: any } = {}) {
  const existente = opts.existente === undefined ? { id: 5, restauranteId: 1, nome: 'Velho', listas: [] } : opts.existente;
  const prisma: any = {
    fornecedor: {
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async ({ where }: any) => (existente && where.id === 5 && where.restauranteId === 1 ? existente : null)),
      create: jest.fn(async ({ data }: any) => ({ id: 9, ...data, listas: [] })),
      update: jest.fn(async ({ data }: any) => ({ id: 5, ...data })),
    },
    fornecedorLista: { deleteMany: jest.fn(), createMany: jest.fn() },
    lista: {
      findMany: jest.fn(async ({ where }: any) =>
        (where.id.in as number[]).filter((i) => (opts.listasValidas ?? [10, 11]).includes(i)).map((id) => ({ id })),
      ),
    },
    $transaction: jest.fn(async (fn: any) => fn(prisma)),
  };
  return { prisma, service: new FornecedoresService(prisma) };
}

describe('FornecedoresService – criação', () => {
  it('persiste campos novos, nomeNormalizado e tenant vindo do contexto', async () => {
    const { prisma, service } = setup();
    await service.create({ nome: 'Distribuidora Ação', contato: 'c', meioEnvio: 'Email', responsavel: 'R', observacao: 'o' } as any, 1);
    expect(prisma.fornecedor.create.mock.calls[0][0].data).toMatchObject({
      nome: 'Distribuidora Ação', nomeNormalizado: 'distribuidora acao', contato: 'c', meioEnvio: 'Email', responsavel: 'R', observacao: 'o', restauranteId: 1,
    });
    expect(prisma.fornecedor.create.mock.calls[0][0].data).not.toHaveProperty('listaIds');
  });

  it('associa listas únicas do próprio tenant', async () => {
    const { prisma, service } = setup();
    await service.create({ nome: 'A', listaIds: [10, 11] } as any, 1);
    expect(prisma.lista.findMany.mock.calls[0][0].where).toMatchObject({ restauranteId: 1, deletado: false, id: { in: [10, 11] } });
    expect(prisma.fornecedor.create.mock.calls[0][0].data.listas).toEqual({ create: [{ listaId: 10 }, { listaId: 11 }] });
  });

  it('lista de outro tenant/inexistente => 400 e nada é criado', async () => {
    const { prisma, service } = setup();
    await expect(service.create({ nome: 'A', listaIds: [10, 99] } as any, 1)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.fornecedor.create).not.toHaveBeenCalled();
  });

  it('nome duplicado (P2002) => 409', async () => {
    const { prisma, service } = setup();
    prisma.fornecedor.create.mockRejectedValue({ code: 'P2002' });
    await expect(service.create({ nome: 'A' } as any, 1)).rejects.toBeInstanceOf(ConflictException);
  });

  it('string vazia vira null nos campos opcionais', async () => {
    const { prisma, service } = setup();
    await service.create({ nome: 'A', contato: '', cnpj: '' } as any, 1);
    expect(prisma.fornecedor.create.mock.calls[0][0].data).toMatchObject({ contato: null, cnpj: null });
  });
});

describe('FornecedoresService – leitura', () => {
  it('findAll inclui associações e filtra por tenant', async () => {
    const { prisma, service } = setup();
    prisma.fornecedor.findMany.mockResolvedValue([{ id: 1, listas: [{ lista: { id: 10, nome: 'L' } }] }]);
    const r = await service.findAll(1, true);
    expect(prisma.fornecedor.findMany.mock.calls[0][0].where).toEqual({ restauranteId: 1, ativo: true });
    expect(prisma.fornecedor.findMany.mock.calls[0][0].include.listas).toBeDefined();
    expect(r[0].listas).toEqual([{ id: 10, nome: 'L' }]);
  });

  it('findOne de outro tenant => 404', async () => {
    const { service } = setup();
    await expect(service.findOne(5, 2)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('FornecedoresService – atualização', () => {
  it('sem listaIds preserva associações (não toca em fornecedorLista)', async () => {
    const { prisma, service } = setup();
    await service.update(5, { contato: 'novo' } as any, 1);
    expect(prisma.fornecedorLista.deleteMany).not.toHaveBeenCalled();
    expect(prisma.fornecedorLista.createMany).not.toHaveBeenCalled();
    expect(prisma.fornecedor.update.mock.calls[0][0].data).toEqual({ contato: 'novo' });
  });

  it('campos ausentes são preservados; null/"" limpam', async () => {
    const { prisma, service } = setup();
    await service.update(5, { contato: null, observacao: '', meioEnvio: ' WhatsApp ' } as any, 1);
    expect(prisma.fornecedor.update.mock.calls[0][0].data).toEqual({ contato: null, observacao: null, meioEnvio: 'WhatsApp' });
  });

  it('nome recalcula nomeNormalizado', async () => {
    const { prisma, service } = setup();
    await service.update(5, { nome: ' Café  Bom ' } as any, 1);
    expect(prisma.fornecedor.update.mock.calls[0][0].data).toEqual({ nome: 'Café  Bom', nomeNormalizado: 'cafe bom' });
  });

  it('listaIds substitui conjunto explicitamente (remove sobras, adiciona novas)', async () => {
    const { prisma, service } = setup();
    await service.update(5, { listaIds: [10, 11] } as any, 1);
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.fornecedorLista.deleteMany).toHaveBeenCalledWith({ where: { fornecedorId: 5, listaId: { notIn: [10, 11] } } });
    expect(prisma.fornecedorLista.createMany).toHaveBeenCalledWith({
      data: [{ fornecedorId: 5, listaId: 10 }, { fornecedorId: 5, listaId: 11 }], skipDuplicates: true,
    });
  });

  it('listaIds [] remove todas', async () => {
    const { prisma, service } = setup();
    await service.update(5, { listaIds: [] } as any, 1);
    expect(prisma.fornecedorLista.deleteMany).toHaveBeenCalledWith({ where: { fornecedorId: 5, listaId: { notIn: [] } } });
    expect(prisma.fornecedorLista.createMany).not.toHaveBeenCalled();
  });

  it('listaIds inválidos => 400 sem alterar nada', async () => {
    const { prisma, service } = setup();
    await expect(service.update(5, { contato: 'x', listaIds: [99] } as any, 1)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.fornecedor.update).not.toHaveBeenCalled();
    expect(prisma.fornecedorLista.deleteMany).not.toHaveBeenCalled();
  });

  it('outro tenant => 404; P2002 => 409', async () => {
    const { prisma, service } = setup();
    await expect(service.update(5, { nome: 'x' } as any, 2)).rejects.toBeInstanceOf(NotFoundException);
    prisma.fornecedor.update.mockRejectedValue({ code: 'P2002' });
    await expect(service.update(5, { nome: 'x' } as any, 1)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('FornecedoresService – exportação', () => {
  it('gera CSV RFC 4180 com CRLF e todas as colunas', async () => {
    const { prisma, service } = setup();
    prisma.fornecedor.findMany.mockResolvedValue([{ nome: 'A, B', contato: null, meioEnvio: 'Email', responsavel: null, observacao: 'x\ny' }]);
    expect(await service.exportarCsv(1)).toBe('Nome,Contato,Meio de Envio,Responsável,Observação\r\n"A, B",,Email,,"x\r\ny"\r\n');
    expect(prisma.fornecedor.findMany.mock.calls[0][0].where).toEqual({ restauranteId: 1 });
  });
});

describe('FornecedoresService – listas disponíveis', () => {
  it('lista só listas não deletadas do tenant', async () => {
    const { prisma, service } = setup();
    prisma.lista.findMany.mockResolvedValue([{ id: 10, nome: 'L' }]);
    await service.listasDisponiveis(1);
    expect(prisma.lista.findMany.mock.calls[0][0].where).toEqual({ restauranteId: 1, deletado: false });
  });
});
