import { ForbiddenException } from '@nestjs/common';
import { PontoCorrecoesTenantGuard } from './ponto-correcoes-tenant.guard';

const context = (role: string, restauranteId?: string) => ({
  switchToHttp: () => ({ getRequest: () => ({ user: { role }, query: restauranteId ? { restauranteId } : {} }) }),
}) as any;

describe('PontoCorrecoesTenantGuard', () => {
  it('exige restauranteId válido apenas do SUPER_ADMIN', () => {
    const guard = new PontoCorrecoesTenantGuard();
    expect(() => guard.canActivate(context('SUPER_ADMIN'))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context('SUPER_ADMIN', '0'))).toThrow(ForbiddenException);
    expect(guard.canActivate(context('SUPER_ADMIN', '7'))).toBe(true);
    expect(guard.canActivate(context('ADMIN'))).toBe(true);
  });
});
