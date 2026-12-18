import { ForbiddenException } from '@nestjs/common';
import { AuthorizationGuard } from './authorization.guard';

describe('AuthorizationGuard', () => {
  const user = { id: 2, role: 'COLLABORATOR', restauranteId: 7 };
  function fixture() {
    const service = { allowed: jest.fn().mockResolvedValue(false) };
    const prisma = { usuario: { findFirst: jest.fn().mockResolvedValue({ id: 2, restauranteId: 7, ativo: true, aprovado: true, areas: [] }) } };
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue('PONTO_ESPELHO_LER') };
    const guard = new AuthorizationGuard(reflector as any, service as any, prisma as any);
    const context = (request: any) => ({ getClass: () => ({}), getHandler: () => ({}), switchToHttp: () => ({ getRequest: () => request }) }) as any;
    return { service, prisma, guard, context };
  }
  it('nega sem permissão efetiva e não aceita ID do cliente para rota própria', async () => {
    const { guard, service, context } = fixture();
    await expect(guard.canActivate(context({ user, query: { usuarioId: '3' } }))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(context({ user, query: { restauranteId: '8' } }))).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.allowed).not.toHaveBeenCalled();
  });
  it('nega assunto inexistente e não usa identidade do operador personificador', async () => {
    const { guard, prisma, service, context } = fixture();
    prisma.usuario.findFirst.mockResolvedValueOnce(null);
    await expect(guard.canActivate(context({ user }))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(context({ user: { ...user, operatorId: 1, impersonating: true } }))).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.allowed).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }), 7, 'PONTO_ESPELHO_LER', expect.objectContaining({ id: 2 }));
  });
  it('permite apenas quando o serviço aprova e contexto vem do JWT', async () => {
    const { guard, service, context } = fixture();
    service.allowed.mockResolvedValue(true);
    await expect(guard.canActivate(context({ user }))).resolves.toBe(true);
  });
});
