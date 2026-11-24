import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class FornecedorAcessoService {
  constructor(private readonly prisma: PrismaService) {}

  async convidar(fornecedorId: number, restauranteId: number, criadoPorId: number, email: string, expiresInDays = 7) {
    return this.prisma.$transaction(async (tx) => {
      const fornecedor = await tx.fornecedor.findFirst({ where: { id: fornecedorId, restauranteId, ativo: true }, select: { id: true } });
      if (!fornecedor) throw new NotFoundException('Fornecedor não encontrado');
      const convite = await tx.fornecedorConvite.create({ data: { token: randomUUID(), email, fornecedorId, restauranteId, criadoPorId, expiraEm: new Date(Date.now() + expiresInDays * 86_400_000) } });
      await tx.appLog.create({ data: { acao: 'FORNECEDOR_CONVITE_EMITIDO', entidade: 'FornecedorConvite', entidadeId: convite.id, restauranteId, usuarioId: criadoPorId, detalhes: { fornecedorId, email } } });
      return convite;
    });
  }

  async revogarConvite(fornecedorId: number, conviteId: number, restauranteId: number, adminId: number) {
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.fornecedorConvite.updateMany({ where: { id: conviteId, fornecedorId, restauranteId, usadoEm: null, revogadoEm: null }, data: { revogadoEm: new Date() } });
      if (revoked.count) {
        await tx.appLog.create({ data: { acao: 'FORNECEDOR_CONVITE_REVOGADO', entidade: 'FornecedorConvite', entidadeId: conviteId, restauranteId, usuarioId: adminId, detalhes: { fornecedorId, conviteId } } });
        return { status: 'REVOGADO' };
      }
      const convite = await tx.fornecedorConvite.findFirst({ where: { id: conviteId, fornecedorId, restauranteId }, select: { usadoEm: true, revogadoEm: true } });
      if (!convite) throw new NotFoundException('Convite não encontrado');
      if (convite.revogadoEm) return { status: 'REVOGADO' };
      throw new ConflictException('Convite não está pendente');
    });
  }

  async aprovar(fornecedorId: number, usuarioId: number, restauranteId: number, adminId: number) {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const acesso = await tx.fornecedorAcesso.updateMany({ where: { fornecedorId, usuarioId, restauranteId, status: 'PENDENTE' }, data: { status: 'APROVADO', aprovadoPorId: adminId, aprovadoEm: now } });
      if (acesso.count !== 1) throw new ConflictException('Acesso pendente não encontrado ou já decidido');
      const usuario = await tx.usuario.updateMany({ where: { id: usuarioId, restauranteId, role: 'SUPPLIER' }, data: { aprovado: true } });
      if (usuario.count !== 1) throw new ConflictException('Usuário fornecedor não encontrado');
      await tx.appLog.create({ data: { acao: 'FORNECEDOR_ACESSO_APROVADO', entidade: 'FornecedorAcesso', restauranteId, usuarioId: adminId, detalhes: { fornecedorId, usuarioId } } });
      return { status: 'APROVADO' };
    });
  }

  async revogar(fornecedorId: number, usuarioId: number, restauranteId: number, adminId: number) {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const acesso = await tx.fornecedorAcesso.updateMany({ where: { fornecedorId, usuarioId, restauranteId, status: { in: ['PENDENTE', 'APROVADO'] } }, data: { status: 'REVOGADO', revogadoPorId: adminId, revogadoEm: now } });
      if (acesso.count !== 1) throw new ConflictException('Acesso não está ativo');
      const usuario = await tx.usuario.updateMany({ where: { id: usuarioId, restauranteId, role: 'SUPPLIER' }, data: { aprovado: false } });
      if (usuario.count !== 1) throw new ConflictException('Usuário fornecedor não encontrado');
      await tx.appLog.create({ data: { acao: 'FORNECEDOR_ACESSO_REVOGADO', entidade: 'FornecedorAcesso', restauranteId, usuarioId: adminId, detalhes: { fornecedorId, usuarioId } } });
      return { status: 'REVOGADO' };
    });
  }
}
