import { ForbiddenException } from '@nestjs/common';
import { ModuloGuard } from './modulo.guard';

describe('ModuloGuard', () => {
  const context = (user: unknown) => ({
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as any;

  const guardFor = (modulo: string | undefined, enabled: Record<string, boolean> = { moduloPonto: true }) => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(modulo) } as any;
    const restaurantes = { findEnabled: jest.fn().mockResolvedValue(enabled) } as any;
    return { guard: new ModuloGuard(reflector, restaurantes), restaurantes };
  };

  it('bloqueia usuário de tenant cujo módulo está desabilitado', async () => {
    const { guard } = guardFor('moduloPonto', { moduloPonto: false });
    await expect(guard.canActivate(context({ restauranteId: 4, role: 'ADMIN' })))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('bloqueia EPI quando o tenant o desabilita', async () => {
    const { guard } = guardFor('moduloAlmoxarifadoEpi', { moduloAlmoxarifadoEpi: false });
    await expect(guard.canActivate(context({ restauranteId: 4, role: 'ADMIN' })))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('bloqueia SUPER_ADMIN sem tenant sem alterar o contrato global do módulo', async () => {
    const { guard, restaurantes } = guardFor('moduloPonto', { moduloPonto: false });
    await expect(guard.canActivate(context({ role: 'SUPER_ADMIN' }))).rejects.toEqual(
      new ForbiddenException('Usuário não está vinculado a nenhum restaurante'),
    );
    expect(restaurantes.findEnabled).not.toHaveBeenCalled();
  });

  it('consulta a flag de catálogo do restaurante selecionado pelo SUPER_ADMIN', async () => {
    const { guard, restaurantes } = guardFor('moduloCatalogoFornecedor', { moduloCatalogoFornecedor: false });
    const request = { user: { role: 'SUPER_ADMIN' }, query: { restauranteId: '9' } };
    await expect(guard.canActivate({
      getHandler: () => ({}), getClass: () => ({}), switchToHttp: () => ({ getRequest: () => request }),
    } as any)).rejects.toBeInstanceOf(ForbiddenException);
    expect(restaurantes.findEnabled).toHaveBeenCalledWith(9);
  });

  it('usa restaurante selecionado pelo CONTADOR', async () => {
    const { guard, restaurantes } = guardFor('moduloPonto');
    const request = { user: { role: 'CONTADOR' }, query: { restauranteId: '9' } };
    await expect(guard.canActivate({
      getHandler: () => ({}), getClass: () => ({}), switchToHttp: () => ({ getRequest: () => request }),
    } as any)).resolves.toBe(true);
    expect(restaurantes.findEnabled).toHaveBeenCalledWith(9);
  });
});
