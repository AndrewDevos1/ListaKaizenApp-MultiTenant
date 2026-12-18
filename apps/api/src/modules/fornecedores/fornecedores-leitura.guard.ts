import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';


// ponytail: autorização e leitura transacionais no serviço; aqui só formato/tenant.
@Injectable()
export class FornecedoresLeituraGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const actor = req.user;
    if (actor?.role === 'ADMIN' || actor?.role === 'SUPER_ADMIN') return true;
    const rid = Number(actor?.restauranteId);
    if (actor?.role !== 'COLLABORATOR' || actor.impersonating || !Number.isInteger(actor.id) || actor.id <= 0 || !Number.isInteger(rid) || rid <= 0 ||
      (req.query?.restauranteId !== undefined && Number(req.query.restauranteId) !== rid)) throw new ForbiddenException();
    return true;
  }
}
