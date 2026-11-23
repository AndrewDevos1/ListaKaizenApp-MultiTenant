import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

@Injectable()
export class PontoCorrecoesTenantGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    if (request.user?.role !== 'SUPER_ADMIN') return true;
    const restauranteId = Number(request.query?.restauranteId);
    if (!Number.isInteger(restauranteId) || restauranteId <= 0) throw new ForbiddenException('Restaurante inválido');
    return true;
  }
}
