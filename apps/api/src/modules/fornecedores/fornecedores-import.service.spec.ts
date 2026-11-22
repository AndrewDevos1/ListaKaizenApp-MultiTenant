import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { FornecedoresImportService, hashLinhas } from './fornecedores-import.service';

const H = 'Nome,Contato,Meio de Envio\r\n';

function setup(existentes: string[] = []) {
  const prisma: any = {
    fornecedor: {
      findMany: jest.fn(async () => existentes.map((n) => ({ nomeNormalizado: n }))),
      createMany: jest.fn(async ({ data }: any) => ({ count: data.length })),
      create: jest.fn(),
      update: jest.fn(),
    },
    fornecedorImportacao: {
      create: jest.fn(async ({ data }: any) => data),
      findFirst: jest.fn(),
      updateMany: jest.fn(async () => ({ count: 1 })),
      update: jest.fn(),
    },
    $transaction: jest.fn(async (fn: any) => fn(prisma)),
  };
  return { prisma, service: new FornecedoresImportService(prisma) };
}

describe('FornecedoresImportService – preview', () => {
  it('valida o arquivo todo, classifica e persiste token UUID com escopo ator+tenant e hash; não grava fornecedores', async () => {
    const { prisma, service } = setup(['velho']);
    const r = await service.preview({ conteudo: `${H}Novo,c,m\r\nVELHO,c,m\r\n,c,m\r\nnovo,x,y\r\n` }, 1, 7);
    expect(r.resumo).toEqual({ total: 4, novos: 1, ignorados: 2, invalidos: 1 });
    expect(r.linhas.map((l: any) => l.acao)).toEqual(['NOVO', 'IGNORAR', 'INVALIDO', 'IGNORAR']);
    expect(r.linhas[1].motivo).toMatch(/já cadastrado/i);
    expect(r.linhas[3].motivo).toMatch(/repetida/i);
    expect(r.token).toMatch(/^[0-9a-f-]{36}$/);
    const data = prisma.fornecedorImportacao.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ token: r.token, restauranteId: 1, criadoPorId: 7 });
    expect(data.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(data.hash).toBe(hashLinhas(data.linhas));
    expect(data.expiraEm.getTime()).toBeGreaterThan(Date.now());
    expect(prisma.fornecedor.createMany).not.toHaveBeenCalled();
    expect(prisma.fornecedor.create).not.toHaveBeenCalled();
    expect(prisma.fornecedor.findMany.mock.calls[0][0].where).toMatchObject({ restauranteId: 1 });
  });

  it('CSV malformado => 400 e nada persistido', async () => {
    const { prisma, service } = setup();
    await expect(service.preview({ conteudo: `${H}A,"b,c\r\n` }, 1, 7)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.fornecedorImportacao.create).not.toHaveBeenCalled();
  });

  it('cabeçalho inexato => 400', async () => {
    const { service } = setup();
    await expect(service.preview({ conteudo: 'nome,contato\r\nA,b' }, 1, 7)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('duplicidade ignora acentos/caixa/espaços', async () => {
    const { service } = setup(['cafe bom']);
    const r = await service.preview({ conteudo: `${H}  CAFÉ   Bom ,c,m\r\n` }, 1, 7);
    expect(r.linhas[0].acao).toBe('IGNORAR');
  });
});

const pend = (linhas: any[], extra: any = {}) => ({
  token: 'tok', restauranteId: 1, criadoPorId: 7, status: 'PENDENTE', linhas, hash: hashLinhas(linhas),
  resultado: null, expiraEm: new Date(Date.now() + 60_000), ...extra,
});
const L = (nome: string, acao: string, extra: any = {}) => ({ linha: 2, valida: acao !== 'INVALIDO', erros: [], nome, acao, ...extra });

describe('FornecedoresImportService – confirmar', () => {
  it('escopo token+tenant+ator; inexistente => 404', async () => {
    const { prisma, service } = setup();
    prisma.fornecedorImportacao.findFirst.mockResolvedValue(null);
    await expect(service.confirmar('tok', 1, 8)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.fornecedorImportacao.findFirst.mock.calls[0][0].where).toEqual({ token: 'tok', restauranteId: 1, criadoPorId: 8 });
  });

  it('grava só NOVO, relata aceitos/inválidos/ignorados e marca CONFIRMADA com resultado', async () => {
    const { prisma, service } = setup();
    prisma.fornecedorImportacao.findFirst.mockResolvedValue(
      pend([L('Novo', 'NOVO', { contato: 'c', meioEnvio: 'm', responsavel: 'r', observacao: 'o' }), L('Velho', 'IGNORAR'), L('', 'INVALIDO')]),
    );
    const r = await service.confirmar('tok', 1, 7);
    expect(r).toEqual({ aceitos: 1, invalidos: 1, ignorados: 1, repetida: false });
    expect(prisma.fornecedor.createMany).toHaveBeenCalledWith({
      data: [{ nome: 'Novo', nomeNormalizado: 'novo', contato: 'c', meioEnvio: 'm', responsavel: 'r', observacao: 'o', restauranteId: 1 }],
      skipDuplicates: true,
    });
    expect(prisma.fornecedorImportacao.updateMany.mock.calls[0][0]).toMatchObject({
      where: { token: 'tok', restauranteId: 1, criadoPorId: 7, status: 'PENDENTE' },
      data: { status: 'CONFIRMADA' },
    });
    expect(prisma.fornecedorImportacao.update.mock.calls[0][0].data.resultado).toEqual({ aceitos: 1, invalidos: 1, ignorados: 1 });
  });

  it('nunca atualiza fornecedor existente (sem overwrite)', async () => {
    const { prisma, service } = setup(['velho']);
    prisma.fornecedorImportacao.findFirst.mockResolvedValue(pend([L('Velho', 'NOVO', { contato: 'outro' })]));
    const r = await service.confirmar('tok', 1, 7);
    expect(r).toMatchObject({ aceitos: 0, ignorados: 1 });
    expect(prisma.fornecedor.update).not.toHaveBeenCalled();
    expect(prisma.fornecedor.createMany).not.toHaveBeenCalled();
  });

  it('já confirmada => devolve resultado salvo (idempotente), sem gravar', async () => {
    const { prisma, service } = setup();
    prisma.fornecedorImportacao.findFirst.mockResolvedValue(pend([], { status: 'CONFIRMADA', resultado: { aceitos: 2, invalidos: 0, ignorados: 1 } }));
    expect(await service.confirmar('tok', 1, 7)).toEqual({ aceitos: 2, invalidos: 0, ignorados: 1, repetida: true });
    expect(prisma.fornecedor.createMany).not.toHaveBeenCalled();
  });

  it('expirada => 400', async () => {
    const { prisma, service } = setup();
    prisma.fornecedorImportacao.findFirst.mockResolvedValue(pend([L('A', 'NOVO')], { expiraEm: new Date(Date.now() - 1) }));
    await expect(service.confirmar('tok', 1, 7)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.fornecedor.createMany).not.toHaveBeenCalled();
  });

  it('hash divergente => 409 sem gravar', async () => {
    const { prisma, service } = setup();
    prisma.fornecedorImportacao.findFirst.mockResolvedValue(pend([L('A', 'NOVO')], { hash: createHash('sha256').update('x').digest('hex') }));
    await expect(service.confirmar('tok', 1, 7)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.fornecedor.createMany).not.toHaveBeenCalled();
  });

  it('corrida: claim perdido relê e devolve resultado da confirmação vencedora', async () => {
    const { prisma, service } = setup();
    prisma.fornecedorImportacao.findFirst
      .mockResolvedValueOnce(pend([L('A', 'NOVO')]))
      .mockResolvedValueOnce(pend([], { status: 'CONFIRMADA', resultado: { aceitos: 1, invalidos: 0, ignorados: 0 } }));
    prisma.fornecedorImportacao.updateMany.mockResolvedValue({ count: 0 });
    expect(await service.confirmar('tok', 1, 7)).toEqual({ aceitos: 1, invalidos: 0, ignorados: 0, repetida: true });
    expect(prisma.fornecedor.createMany).not.toHaveBeenCalled();
  });

  it('corrida com inserção concorrente: createMany devolve menos => diferença vira ignorado', async () => {
    const { prisma, service } = setup();
    prisma.fornecedorImportacao.findFirst.mockResolvedValue(pend([L('A', 'NOVO'), L('B', 'NOVO')]));
    prisma.fornecedor.createMany.mockResolvedValue({ count: 1 });
    expect(await service.confirmar('tok', 1, 7)).toEqual({ aceitos: 1, invalidos: 0, ignorados: 1, repetida: false });
  });

  it('P2002 residual => 409 seguro', async () => {
    const { prisma, service } = setup();
    prisma.fornecedorImportacao.findFirst.mockResolvedValue(pend([L('A', 'NOVO')]));
    prisma.fornecedor.createMany.mockRejectedValue({ code: 'P2002' });
    await expect(service.confirmar('tok', 1, 7)).rejects.toBeInstanceOf(ConflictException);
  });
});
