import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class FornecedorAcessoService {
  constructor(private readonly prisma: PrismaService) {}

  async convidar(fornecedorId: number, restauranteId: number, criadoPorId: number, email: string, expiresInDays = 7) {
    const fornecedor = await this.prisma.fornecedor.findFirst({ where: { id: fornecedorId, restauranteId, ativo: true }, select: { id: true } });
    if (!fornecedor) throw new NotFoundException('Fornecedor não encontrado');
    return this.prisma.fornecedorConvite.create({ data: { token: randomUUID(), email, fornecedorId, restauranteId, criadoPorId, expiraEm: new Date(Date.now() + expiresInDays * 86_400_000) } });
  }

  async aprovar(fornecedorId: number, usuarioId: number, restauranteId: number, adminId: number) {
    return this.prisma.$transaction(async (tx) => {
      const acesso = await tx.fornecedorAcesso.findFirst({ where: { fornecedorId, usuarioId, restauranteId, status: 'PENDENTE' } });
      if (!acesso) throw new NotFoundException('Acesso pendente não encontrado');
      const now = new Date();
      await tx.fornecedorAcesso.update({ where: { id: acesso.id }, data: { status: 'APROVADO', aprovadoPorId: adminId, aprovadoEm: now } });
      await tx.usuario.update({ where: { id: usuarioId }, data: { aprovado: true } });
      return { status: 'APROVADO' };
    });
  }
}
