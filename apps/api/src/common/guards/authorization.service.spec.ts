import { AuthorizationService } from './authorization.service';

const tenant = 7;
const actor = { id: 2, role: 'COLLABORATOR', restauranteId: tenant };
const target = { id: 3, restauranteId: tenant, ativo: true, aprovado: true, areas: [{ areaId: 9 }] };
const self = { ...target, id: 2 };

function fixture() {
  const prisma = {
    usuario: { findUnique: jest.fn().mockResolvedValue({ ...actor, ativo: true, aprovado: true }) },
    restaurante: { findUnique: jest.fn().mockResolvedValue({ ativo: true, moduloPonto: true }) },
    autorizacaoConcessao: { findMany: jest.fn().mockResolvedValue([]) },
  };
  return { service: new AuthorizationService(prisma as any), prisma };
}

describe('AuthorizationService', () => {
  it('permite apenas leitura própria herdada para colaborador ativo', async () => {
    const { service } = fixture();
    expect(await service.allowed(actor, tenant, 'PONTO_ESPELHO_LER', self)).toBe(true);
    expect(await service.allowed(actor, tenant, 'PONTO_ESPELHO_LER', target)).toBe(false);
  });
  it('nega usuário inativo, módulo desligado, tenant diferente e role falsificada', async () => {
    const { service, prisma } = fixture();
    prisma.usuario.findUnique.mockResolvedValueOnce({ ...actor, ativo: false, aprovado: true });
    expect(await service.allowed(actor, tenant, 'PONTO_ESPELHO_LER', self)).toBe(false);
    prisma.restaurante.findUnique.mockResolvedValueOnce({ ativo: true, moduloPonto: false });
    expect(await service.allowed(actor, tenant, 'PONTO_ESPELHO_LER', self)).toBe(false);
    expect(await service.allowed(actor, 8, 'PONTO_ESPELHO_LER', self)).toBe(false);
    expect(await service.allowed({ ...actor, role: 'ADMIN' }, tenant, 'PONTO_ESPELHO_LER', self)).toBe(false);
  });
  it('concessões só ampliam escopo dentro dos limites do perfil, nunca ação ou tenant', async () => {
    const { service, prisma } = fixture();
    prisma.autorizacaoConcessao.findMany.mockResolvedValue([{ escopo: 'TODOS', alvoId: null }]);
    expect(await service.allowed(actor, tenant, 'PONTO_ESPELHO_LER', target)).toBe(false);
    expect(await service.allowed({ ...actor, role: 'ADMIN' }, tenant, 'PONTO_ESPELHO_LER', target)).toBe(false);
    prisma.usuario.findUnique.mockResolvedValue({ ...actor, role: 'ADMIN', ativo: true, aprovado: true });
    expect(await service.allowed({ ...actor, role: 'ADMIN' }, tenant, 'PONTO_ESPELHO_LER', target)).toBe(true);
    expect(await service.allowed({ ...actor, role: 'ADMIN' }, tenant, 'EPI_ADMINISTRAR' as any, target)).toBe(false);
    expect(await service.allowed({ ...actor, role: 'ADMIN' }, tenant, 'PONTO_ESPELHO_LER', { ...target, restauranteId: 8 })).toBe(false);
  });
  it('selecionados não incluem novos funcionários; setor é dinâmico apenas quando explícito', async () => {
    const { service, prisma } = fixture();
    prisma.usuario.findUnique.mockResolvedValue({ ...actor, role: 'ADMIN', ativo: true, aprovado: true });
    const admin = { ...actor, role: 'ADMIN' };
    prisma.autorizacaoConcessao.findMany.mockResolvedValue([{ escopo: 'FUNCIONARIO', alvoId: 4 }]);
    expect(await service.allowed(admin, tenant, 'PONTO_ESPELHO_LER', target)).toBe(false);
    prisma.autorizacaoConcessao.findMany.mockResolvedValue([{ escopo: 'SETOR', alvoId: 9 }]);
    expect(await service.allowed(admin, tenant, 'PONTO_ESPELHO_LER', target)).toBe(true);
    expect(await service.allowed(admin, tenant, 'PONTO_ESPELHO_LER', { ...target, areas: [] })).toBe(false);
  });
  it('ignora concessão revogada e agrega alternativas sem expandir ação', async () => {
    const { service, prisma } = fixture();
    prisma.usuario.findUnique.mockResolvedValue({ ...actor, role: 'ADMIN', ativo: true, aprovado: true });
    prisma.autorizacaoConcessao.findMany.mockResolvedValue([{ escopo: 'FUNCIONARIO', alvoId: 4 }, { escopo: 'FUNCIONARIO', alvoId: 3 }]);
    const admin = { ...actor, role: 'ADMIN' };
    expect(await service.allowed(admin, tenant, 'PONTO_ESPELHO_LER', target)).toBe(true);
    expect(prisma.autorizacaoConcessao.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ revogadaEm: null, acao: 'PONTO_ESPELHO_LER' }) }));
    prisma.autorizacaoConcessao.findMany.mockResolvedValue([]);
    expect(await service.allowed(admin, tenant, 'PONTO_ESPELHO_LER', target)).toBe(false);
    expect(await service.allowed(admin, tenant, 'PONTO_ESPELHO_EQUIPE_LER', target)).toBe(false);
  });
  it('personificação usa somente identidade efetiva, sem privilégios do operador', async () => {
    const { service } = fixture();
    expect(await service.allowed({ ...actor, operatorId: 1, impersonating: true }, tenant, 'PONTO_ESPELHO_LER', target)).toBe(false);
  });
});
