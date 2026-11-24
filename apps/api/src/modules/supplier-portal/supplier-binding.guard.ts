import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class SupplierBindingGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    const user = context.switchToHttp().getRequest().user;
    const acesso = await this.prisma.fornecedorAcesso.findFirst({
      where: { usuarioId: user?.id, restauranteId: user?.restauranteId ?? undefined, status: 'APROVADO', usuario: { role: 'SUPPLIER', ativo: true, aprovado: true }, fornecedor: { ativo: true, restauranteId: user?.restauranteId ?? undefined } },
      select: { id: true },
    });
    if (!acesso) throw new ForbiddenException('Acesso de fornecedor inválido');
    return true;
  }
}
