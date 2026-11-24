import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class SupplierBindingGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    const usuarioId = context.switchToHttp().getRequest().user?.id;
    const acesso = await this.prisma.fornecedorAcesso.findFirst({
      where: { usuarioId, status: 'APROVADO', usuario: { role: 'SUPPLIER', ativo: true, aprovado: true }, fornecedor: { ativo: true } },
      select: { id: true },
    });
    if (!acesso) throw new ForbiddenException('Acesso de fornecedor inválido');
    return true;
  }
}
