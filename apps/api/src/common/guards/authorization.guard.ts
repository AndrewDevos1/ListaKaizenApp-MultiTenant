import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { Action, AuthorizationService } from './authorization.service';

const ACTION_KEY = 'authorization:action';
export const RequireAction = (action: Action) => SetMetadata(ACTION_KEY, action);

@Injectable()
export class AuthorizationGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly authorization: AuthorizationService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const action = this.reflector.getAllAndOverride<Action>(ACTION_KEY, [context.getHandler(), context.getClass()]);
    if (!action) throw new ForbiddenException('Ação não mapeada');
    const request = context.switchToHttp().getRequest();
    const { user } = request;
    // Pilot owns its subject: never trust query/route IDs on a self-scoped route.
    if (action === 'PONTO_ESPELHO_LER' && (request.query?.usuarioId !== undefined || request.params?.usuarioId !== undefined || (request.query?.restauranteId !== undefined && String(request.query.restauranteId) !== String(user?.restauranteId)))) throw new ForbiddenException('Escopo próprio');
    const subject = await this.prisma.usuario.findFirst({ where: { id: user?.id, restauranteId: user?.restauranteId }, select: { id: true, restauranteId: true, ativo: true, aprovado: true, areas: { select: { areaId: true } } } });
    if (!subject || !await this.authorization.allowed(user, user.restauranteId, action, subject)) throw new ForbiddenException('Acesso não autorizado');
    return true;
  }
}
