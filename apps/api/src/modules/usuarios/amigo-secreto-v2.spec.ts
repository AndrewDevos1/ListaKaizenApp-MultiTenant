import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { cycle } from './amigo-secreto-cycle';
import { AmigoSecretoService } from './amigo-secreto.service';

const people = ['Ana', 'Beto', 'Caio', 'Dani'].map((name, i) => ({ id: String(i), name, phone: `1198765000${i}` }));
const actor = { id: 1, role: 'ADMIN', restauranteId: 7 };

describe('ciclo único', () => {
  it('respeita ordem manual inclusive último para primeiro', () => {
    expect(cycle(people, 'manual', []).map(p => [p.giverId, p.receiverId])).toEqual([['0','1'],['1','2'],['2','3'],['3','0']]);
  });
  it('preserva arestas fixas e completa um único ciclo', () => {
    for (let i = 0; i < 20; i++) {
      const pairs = cycle(people, 'secret', [{ giverId: '0', receiverId: '1' }]);
      expect(pairs).toContainEqual({ giverId: '0', receiverId: '1' });
      let current = '0'; const visited = new Set<string>();
      for (let step = 0; step < people.length; step++) { expect(visited.has(current)).toBe(false); visited.add(current); current = pairs.find(p => p.giverId === current)!.receiverId; }
      expect(current).toBe('0');
    }
  });
  it('rejeita IDs e arestas malformados sem travar', () => {
    expect(() => cycle(people, 'secret', [null as any])).toThrow(BadRequestException);
    expect(() => cycle(people, 'secret', [{ giverId: '0', receiverId: '1', injected: 'x' } as any])).toThrow(BadRequestException);
  });
  it('fecha cadeia fixa que cobre todos os participantes', () => {
    expect(cycle(people, 'secret', [{ giverId: '0', receiverId: '1' }, { giverId: '1', receiverId: '2' }, { giverId: '2', receiverId: '3' }])).toContainEqual({ giverId: '3', receiverId: '0' });
  });
  it('rejeita autoatribuição, bifurcação, subciclo e destino ausente', () => {
    for (const fixed of [[{giverId:'0',receiverId:'0'}], [{giverId:'0',receiverId:'1'},{giverId:'0',receiverId:'2'}], [{giverId:'0',receiverId:'1'},{giverId:'1',receiverId:'0'}], [{giverId:'0',receiverId:'9'}]]) {
      expect(() => cycle(people, 'secret', fixed)).toThrow(BadRequestException);
    }
  });
});

describe('persistência e sigilo', () => {
  const prisma: any = { restaurante: { findFirst: jest.fn() }, amigoSecreto: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() }, amigoSecretoRevelacao: { create: jest.fn() }, $transaction: jest.fn() };
  const service = new AmigoSecretoService(prisma);
  beforeEach(() => { jest.resetAllMocks(); prisma.restaurante.findFirst.mockResolvedValue({ id: 7 }); });
  it('nega papel, tenant e personificação antes de consultar sorteios', async () => {
    for (const invalid of [{...actor, role:'COLLABORATOR'}, {...actor, restauranteId:8}, {...actor, impersonating:true}, {...actor, role:'SUPER_ADMIN'}]) {
      await expect(service.list(7, invalid)).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(prisma.amigoSecreto.findMany).not.toHaveBeenCalled();
  });
  it('rascunho sigiloso não devolve pares após calcular; revelação registra ator', async () => {
    const draft = { id: 4, restauranteId: 7, status: 'DRAFT', mode: 'secret', name: 'Equipe', countryCode: '55', participants: people, fixed: [], pairs: null };
    prisma.amigoSecreto.findFirst.mockResolvedValue(draft);
    prisma.amigoSecreto.updateMany.mockResolvedValue({ count: 1 });
    await expect(service.draw(7, actor, 4)).resolves.toMatchObject({ pairs: undefined });
    expect(prisma.amigoSecreto.updateMany.mock.calls[0][0].data.pairs).toHaveLength(4);
    prisma.$transaction.mockImplementation(async (fn: any) => fn(prisma));
    prisma.amigoSecreto.findFirst.mockResolvedValue({ ...draft, status: 'FINAL', pairs: [{giverId:'0',receiverId:'1'}] });
    await expect(service.reveal(7, actor, 4)).resolves.toEqual({ pairs: [{giverId:'0',receiverId:'1'}] });
    expect(prisma.amigoSecretoRevelacao.create).toHaveBeenCalledWith({ data: { sorteioId: 4, actorId: 1, restauranteId: 7 } });
  });
  it('finalizado bloqueia edição e sorteio repetido', async () => {
    prisma.amigoSecreto.findFirst.mockResolvedValue({ id: 4, restauranteId: 7, status: 'FINAL' });
    await expect(service.draw(7, actor, 4)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.update(7, actor, 4, { name: 'Equipe', countryCode: '55', mode: 'secret', participants: people, fixed: [] })).rejects.toBeInstanceOf(ConflictException);
  });
});
