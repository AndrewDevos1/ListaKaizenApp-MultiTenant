import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ListasService } from './listas.service';

function fixture() {
  const tx = {
    lista: { findFirst: jest.fn().mockResolvedValue({ id: 5 }), create: jest.fn().mockResolvedValue({ id: 5 }) },
    area: { findFirst: jest.fn().mockResolvedValue({ id: 3 }) },
    usuario: { count: jest.fn().mockResolvedValue(0) },
    item: { findMany: jest.fn().mockResolvedValue([{ id: 22 }]) },
    listaItemRef: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    listaColaborador: { createMany: jest.fn() },
    appLog: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
    $executeRaw: jest.fn(),
  };
  const db = { $transaction: jest.fn().mockImplementation((fn) => fn(tx)) };
  return { tx, db, service: new ListasService(db as any, {} as any) };
}
describe('seleção exata do catálogo', () => {
  const itens = [{ itemId: 22, quantidadeMinima: 2.5 }];
  const chaveIdempotencia = '9eed43c5-e033-4d36-8491-c3977d10c2f5';
  it('vincula pelo ID real e restringe lista/item/fornecedor ao tenant', async () => {
    const { tx, service } = fixture();
    await expect(service.adicionarCatalogo(5, itens, 9)).resolves.toEqual({ adicionados: 1, duplicados: 0 });
    expect(tx.lista.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 5, restauranteId: 9, deletado: false } }));
    expect(tx.item.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id: { in: [22] }, restauranteId: 9, ativo: true,
      OR: [{ fornecedorId: null }, { fornecedor: { is: { restauranteId: 9, ativo: true, restaurante: { moduloCatalogoFornecedor: true } } } }],
    } }));
    expect(tx.listaItemRef.createMany).toHaveBeenCalledWith({ data: [{ listaId: 5, itemId: 22, quantidadeMinima: 2.5 }], skipDuplicates: true });
  });
  it('não altera quantidades de duplicatas e informa contagem', async () => {
    const { tx, service } = fixture();
    tx.listaItemRef.createMany.mockResolvedValue({ count: 0 });
    await expect(service.adicionarCatalogo(5, itens, 9)).resolves.toEqual({ adicionados: 0, duplicados: 1 });
  });
  it('rejeita item indisponível antes de gravar', async () => {
    const { tx, service } = fixture();
    tx.item.findMany.mockResolvedValue([]);
    await expect(service.adicionarCatalogo(5, itens, 9)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.listaItemRef.createMany).not.toHaveBeenCalled();
  });
  it('não grava lista de outro tenant nem seleção repetida', async () => {
    const { tx, service } = fixture();
    tx.lista.findFirst.mockResolvedValueOnce(null);
    await expect(service.adicionarCatalogo(5, itens, 9)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.adicionarCatalogo(5, [...itens, ...itens], 9)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.listaItemRef.createMany).not.toHaveBeenCalled();
  });
  it('cria lista e vínculos selecionados numa única transação', async () => {
    const { tx, db, service } = fixture();
    await expect(service.criarComCatalogo({ nome: 'Nova', areaId: 3, itens, chaveIdempotencia }, 9, 7)).resolves.toEqual({ id: 5 });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.lista.create).toHaveBeenCalledWith({ data: { nome: 'Nova', descricao: undefined, areaId: 3, restauranteId: 9 } });
    expect(tx.listaItemRef.createMany).toHaveBeenCalledWith({ data: [{ listaId: 5, itemId: 22, quantidadeMinima: 2.5 }] });
  });
  it('rejeita área/item alheios antes de criar a lista', async () => {
    const { tx, service } = fixture();
    tx.area.findFirst.mockResolvedValueOnce(null);
    await expect(service.criarComCatalogo({ nome: 'Nova', areaId: 3, itens, chaveIdempotencia }, 9, 7)).rejects.toBeInstanceOf(NotFoundException);
    tx.item.findMany.mockResolvedValueOnce([]);
    await expect(service.criarComCatalogo({ nome: 'Nova', itens, chaveIdempotencia }, 9, 7)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.lista.create).not.toHaveBeenCalled();
  });
  it('reutiliza o resultado da mesma chave sem criar uma segunda lista', async () => {
    const { tx, service } = fixture();
    const dto = { nome: 'Nova', itens, chaveIdempotencia };
    await service.criarComCatalogo(dto, 9, 7);
    const log = tx.appLog.create.mock.calls[0][0].data;
    tx.appLog.findFirst.mockResolvedValue({ entidadeId: 5, detalhes: log.detalhes });
    await expect(service.criarComCatalogo(dto, 9, 7)).resolves.toEqual({ id: 5 });
    await expect(service.criarComCatalogo({ ...dto, nome: 'Outra' }, 9, 7)).rejects.toThrow();
    expect(tx.lista.create).toHaveBeenCalledTimes(1);
  });
  it('permite lista vazia', async () => {
    const { tx, service } = fixture();
    await expect(service.criarComCatalogo({ nome: 'Vazia', itens: [], chaveIdempotencia }, 9, 7)).resolves.toEqual({ id: 5 });
    expect(tx.listaItemRef.createMany).not.toHaveBeenCalled();
  });
});
