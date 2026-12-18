import { AuthorizationService } from './authorization.service';
import { CargosService } from '../../modules/usuarios/cargos.service';

const tenant = 7;
const actor = { id: 2, role: 'COLLABORATOR', restauranteId: tenant };
const subject = { id: 3, restauranteId: tenant, ativo: true, aprovado: true, areas: [{ areaId: 9 }] };
function fixture() {
  const prisma: any = {
    usuario: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue({ ...actor, ativo: true, aprovado: true, cargoId: 11 }), findFirst: jest.fn().mockResolvedValue(subject), update: jest.fn() },
    restaurante: { findUnique: jest.fn().mockResolvedValue({ ativo: true, moduloPonto: true }) },
    cargo: { findFirst: jest.fn().mockResolvedValue({ id: 11, restauranteId: tenant, ativo: true, concessoes: [{ acao: 'PONTO_ESPELHO_EQUIPE_LER', escopo: 'SETOR', alvoId: 9 }] }), create: jest.fn(), update: jest.fn() },
    cargoConcessao: { deleteMany: jest.fn() },
    $queryRaw: jest.fn().mockImplementation(async (strings: TemplateStringsArray) => strings.join('?').includes("role = 'ADMIN'") ? [{ id: 1 }] : [{ id: 3, cargo_id: null }]),
    area: { findFirst: jest.fn().mockResolvedValue({ id: 9 }) },
    autorizacaoConcessao: { findMany: jest.fn().mockResolvedValue([]) },
    cargoAuditoria: { create: jest.fn() },
  };
  prisma.$transaction = (fn: any) => fn(prisma);
  return { prisma, auth: new AuthorizationService(prisma), cargos: new CargosService(prisma) };
}
describe('cargos delegados', () => {
  it('libera leitura explícita apenas no setor; alteração e desativação revogam em sessão aberta', async () => {
    const { auth, prisma } = fixture();
    expect(await auth.allowed(actor, tenant, 'PONTO_ESPELHO_EQUIPE_LER', subject)).toBe(true);
    expect(await auth.allowed(actor, tenant, 'PONTO_ESPELHO_EQUIPE_LER', { ...subject, areas: [{ areaId: 10 }] })).toBe(false);
    expect(await auth.allowed(actor, tenant, 'DOCUMENTOS_LER', subject)).toBe(false);
    prisma.cargo.findFirst.mockResolvedValueOnce({ id: 11, ativo: false, concessoes: [] });
    expect(await auth.allowed(actor, tenant, 'PONTO_ESPELHO_EQUIPE_LER', subject)).toBe(false);
  });
  it('não delega sem cargo nem durante personificação', async () => {
    const { auth, prisma } = fixture();
    prisma.usuario.findUnique.mockResolvedValueOnce({ ...actor, ativo: true, aprovado: true, cargoId: null });
    expect(await auth.allowed(actor, tenant, 'PONTO_ESPELHO_EQUIPE_LER', subject)).toBe(false);
    expect(await auth.allowed({ ...actor, impersonating: true }, tenant, 'PONTO_ESPELHO_EQUIPE_LER', subject)).toBe(false);
    expect(prisma.cargo.findFirst).not.toHaveBeenCalled();
  });
  it('nega atribuição própria, privilegiada ou de outro restaurante sem escrita', async () => {
    const { cargos, prisma } = fixture();
    const admin = { id: 1, role: 'ADMIN', restauranteId: tenant };
    await expect(cargos.atribuir(admin, 2, 2, 11)).rejects.toThrow();
    prisma.$queryRaw.mockResolvedValueOnce([]); // role privilegiada não satisfaz o predicado bloqueado
    await expect(cargos.atribuir(admin, 7, 3, 11)).rejects.toThrow();
    prisma.$queryRaw.mockResolvedValueOnce([]); // usuário de outro restaurante
    await expect(cargos.atribuir(admin, 7, 3, 11)).rejects.toThrow();
    expect(prisma.usuario.update).not.toHaveBeenCalled();
  });
  it('lista apenas colaboradores ativos e campos mínimos do tenant para atribuição', async () => {
    const { cargos, prisma } = fixture();
    await cargos.colaboradores({ id: 1, role: 'ADMIN', restauranteId: tenant }, tenant);
    expect(prisma.usuario.findMany).toHaveBeenCalledWith({ where: { restauranteId: tenant, role: 'COLLABORATOR', ativo: true }, select: { id: true, nome: true, cargoId: true }, orderBy: { nome: 'asc' } });
  });
  it('recusa mutação se autoridade admin mudar antes do bloqueio transacional', async () => {
    const { cargos, prisma } = fixture();
    prisma.$queryRaw.mockResolvedValueOnce([]);
    await expect(cargos.criar({ id: 1, role: 'ADMIN', restauranteId: tenant }, tenant, { nome: 'Salão', concessoes: [] })).rejects.toThrow();
    expect(prisma.cargo.create).not.toHaveBeenCalled();
    expect(prisma.cargoAuditoria.create).not.toHaveBeenCalled();
  });
  it('bloqueia primeiro autor e depois alvo na atribuição', async () => {
    const { cargos, prisma } = fixture();
    await cargos.atribuir({ id: 1, role: 'ADMIN', restauranteId: tenant }, tenant, 3, null);
    expect(prisma.$queryRaw.mock.calls[0][0].join('?')).toContain("role = 'ADMIN'");
    expect(prisma.$queryRaw.mock.calls[1][0].join('?')).toContain("role = 'COLLABORATOR'");
  });
  it('cria cargo com concessão setorial e auditoria sem credenciais', async () => {
    const { cargos, prisma } = fixture();
    prisma.cargo.create.mockResolvedValue({ id: 11, nome: 'Salão', concessoes: [] });
    await expect(cargos.criar({ id: 1, role: 'ADMIN', restauranteId: tenant }, tenant, { nome: ' Salão ', concessoes: [{ acao: 'PONTO_ESPELHO_EQUIPE_LER', escopo: 'SETOR', alvoId: 9 }] })).resolves.toMatchObject({ nome: 'Salão' });
    expect(prisma.cargo.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ restauranteId: tenant, concessoes: { create: [{ acao: 'PONTO_ESPELHO_EQUIPE_LER', escopo: 'SETOR', alvoId: 9 }] } }) }));
    expect(prisma.cargoAuditoria.create).toHaveBeenCalledTimes(1);
  });
  it('atribui e revoga cargo na mesma identidade sem mudar role', async () => {
    const { cargos, prisma } = fixture();
    const admin = { id: 1, role: 'ADMIN', restauranteId: tenant };
    await expect(cargos.atribuir(admin, tenant, 3, 11)).resolves.toEqual({ usuarioId: 3, cargoId: 11 });
    expect(prisma.usuario.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { cargoId: 11 } });
    await expect(cargos.atribuir(admin, tenant, 3, null)).resolves.toEqual({ usuarioId: 3, cargoId: null });
    expect(prisma.usuario.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { cargoId: null } });
    expect(prisma.cargoAuditoria.create).toHaveBeenCalledTimes(2);
  });
  it('recusa escopo de pessoa ou setor para leitura de fornecedores', async () => {
    const { cargos, prisma } = fixture();
    const admin = { id: 1, role: 'ADMIN', restauranteId: tenant };
    await expect(cargos.criar(admin, tenant, { nome: 'Compras', concessoes: [{ acao: 'FORNECEDOR_LER', escopo: 'SETOR', alvoId: 9 }] })).rejects.toThrow();
    await expect(cargos.criar(admin, tenant, { nome: 'Compras', concessoes: [{ acao: 'FORNECEDOR_LER', escopo: 'FUNCIONARIO', alvoId: 3 }] })).rejects.toThrow();
    expect(prisma.cargo.create).not.toHaveBeenCalled();
  });
  it('recusa concessão não mapeada, alvo inexistente e escopo inválido', async () => {
    const { cargos, prisma } = fixture();
    const admin = { id: 1, role: 'ADMIN', restauranteId: tenant };
    await expect(cargos.criar(admin, 7, { nome: 'Gerente', concessoes: [{ acao: 'DOCUMENTOS_LER', escopo: 'TODOS' }] })).rejects.toThrow();
    prisma.area.findFirst.mockResolvedValueOnce(null);
    await expect(cargos.criar(admin, 7, { nome: 'Gerente', concessoes: [{ acao: 'PONTO_ESPELHO_EQUIPE_LER', escopo: 'SETOR', alvoId: 99 }] })).rejects.toThrow();
    expect(prisma.cargo.create).not.toHaveBeenCalled();
  });
});
