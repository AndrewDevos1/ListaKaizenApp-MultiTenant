import { Injectable, NotFoundException, ConflictException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { FilterUsuariosDto } from './dto/filter-usuarios.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpdateUsuarioDto } from './dto/update-usuario.dto';
import { CriarUsuarioDto } from './dto/criar-usuario.dto';
import { AlterarSenhaDto } from './dto/alterar-senha.dto';

type Operator = { role: UserRole; restauranteId: number | null; impersonating?: boolean };

@Injectable()
export class UsuariosService {
  constructor(private prisma: PrismaService) {}

  private async findUsuarioOrFail(id: number, restauranteId: number) {
    const usuario = await this.prisma.usuario.findFirst({
      where: { id, restauranteId },
    });
    if (!usuario) {
      throw new NotFoundException('Usuário não encontrado');
    }
    return usuario;
  }

  private authorize(operator: Operator, restauranteId: number, target?: { role: UserRole }, assignedRole?: UserRole) {
    if (!operator || operator.impersonating ||
        (operator.role !== UserRole.ADMIN && operator.role !== UserRole.SUPER_ADMIN) ||
        (operator.role !== UserRole.SUPER_ADMIN && operator.restauranteId !== restauranteId) ||
        (operator.role !== UserRole.SUPER_ADMIN &&
          ((assignedRole !== undefined && ![UserRole.ADMIN, UserRole.COLLABORATOR, UserRole.SUPPLIER].some(role => role === assignedRole)) ||
           target?.role === UserRole.SUPER_ADMIN || target?.role === UserRole.CONTADOR))) {
      throw new ForbiddenException('Operação administrativa não autorizada');
    }
  }

  async findAll(restauranteId: number, filter: FilterUsuariosDto) {
    const where: any = { restauranteId };

    if (filter.role !== undefined) {
      where.role = filter.role;
    }
    if (filter.aprovado !== undefined) {
      where.aprovado = filter.aprovado;
    }

    return this.prisma.usuario.findMany({
      where,
      select: {
        id: true,
        nome: true,
        email: true,
        username: true,
        role: true,
        aprovado: true,
        ativo: true,
        criadoEm: true,
      },
      orderBy: { criadoEm: 'desc' },
    });
  }

  private guardedWhere(id: number, restauranteId: number, target: { role: UserRole }) {
    return { id, restauranteId, role: target.role };
  }

  private async guardedUpdate(id: number, restauranteId: number, target: { role: UserRole }, data: Prisma.UsuarioUpdateManyMutationInput,
    select: Prisma.UsuarioSelect, client: Prisma.TransactionClient = this.prisma) {
    const where = this.guardedWhere(id, restauranteId, target);
    const result = await client.usuario.updateMany({ where, data });
    if (result.count !== 1) throw new ConflictException('Usuário alterado durante a operação');
    const updated = await client.usuario.findFirst({ where: { id, restauranteId, role: (data.role as UserRole | undefined) ?? target.role }, select });
    if (!updated) throw new ConflictException('Usuário alterado durante a operação');
    return updated;
  }

  async aprovar(id: number, restauranteId: number, operator: Operator) {
    const target = await this.findUsuarioOrFail(id, restauranteId);
    this.authorize(operator, restauranteId, target);

    return this.guardedUpdate(id, restauranteId, target, { aprovado: true }, {
      id: true, nome: true, email: true, role: true, aprovado: true, ativo: true,
    });
  }

  async desativar(id: number, restauranteId: number, operator: Operator) {
    const target = await this.findUsuarioOrFail(id, restauranteId);
    this.authorize(operator, restauranteId, target);

    return this.guardedUpdate(id, restauranteId, target, { ativo: false }, {
      id: true, nome: true, email: true, role: true, aprovado: true, ativo: true,
    });
  }

  async update(id: number, restauranteId: number, dto: UpdateUsuarioDto, operator: Operator) {
    if (dto.email !== undefined) throw new BadRequestException('Alteração direta de e-mail indisponível');
    const target = await this.findUsuarioOrFail(id, restauranteId);
    this.authorize(operator, restauranteId, target, dto.role);

    const data: any = {};
    if (dto.nome !== undefined) data.nome = dto.nome;
    if (dto.username !== undefined) data.username = dto.username;
    if (dto.role !== undefined) data.role = dto.role;

    const select = { id: true, nome: true, email: true, username: true, role: true, aprovado: true, ativo: true };
    if (typeof dto.username !== 'string') return this.guardedUpdate(id, restauranteId, target, data, select);

    return this.prisma.$transaction(async tx => {
      const identifier = dto.username!.toLowerCase();
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${identifier}, 0))`;
      const existing = await tx.usuario.findFirst({ where: { id: { not: id }, OR: [
        { email: { equals: dto.username, mode: 'insensitive' } },
        { username: { equals: dto.username, mode: 'insensitive' } },
      ] } });
      if (existing) throw new ConflictException('Identificador já cadastrado');
      return this.guardedUpdate(id, restauranteId, target, data, select, tx);
    });
  }

  async updateRole(id: number, restauranteId: number, dto: UpdateRoleDto, operator: Operator) {
    const target = await this.findUsuarioOrFail(id, restauranteId);
    this.authorize(operator, restauranteId, target, dto.role);

    return this.guardedUpdate(id, restauranteId, target, { role: dto.role }, {
      id: true, nome: true, email: true, role: true, aprovado: true, ativo: true,
    });
  }

  async criar(restauranteId: number, dto: CriarUsuarioDto, operator: Operator) {
    this.authorize(operator, restauranteId, undefined, dto.role);
    const hashedPassword = await bcrypt.hash(dto.senha, 10);
    const identifiers = [dto.email, dto.username].filter((value): value is string => Boolean(value));
    const locks = [...new Set(identifiers.map(value => value.toLowerCase()))].sort();

    return this.prisma.$transaction(async tx => {
      for (const identifier of locks) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${identifier}, 0))`;
      }
      const existing = await tx.usuario.findFirst({ where: { OR: identifiers.flatMap(identifier => [
        { email: { equals: identifier, mode: 'insensitive' as const } },
        { username: { equals: identifier, mode: 'insensitive' as const } },
      ]) } });
      if (existing) throw new ConflictException('Identificador já cadastrado');

      return tx.usuario.create({
        data: {
        nome: dto.nome,
        email: dto.email,
        username: dto.username,
        senha: hashedPassword,
        role: dto.role ?? UserRole.COLLABORATOR,
        restauranteId,
        aprovado: true,
        ativo: true,
      },
      select: {
        id: true,
        nome: true,
        email: true,
        username: true,
        role: true,
        aprovado: true,
        ativo: true,
      },
      });
    });
  }

  private async rotatePassword(id: number, restauranteId: number, target: { role: UserRole }, hashed: string) {
    await this.prisma.$transaction(async (tx) => {
      const rotated = await tx.usuario.updateMany({
        where: this.guardedWhere(id, restauranteId, target),
        data: { senha: hashed, credentialVersion: { increment: 1 } },
      });
      if (rotated.count !== 1) throw new ConflictException('Usuário alterado durante a operação');
      const now = new Date();
      await tx.credentialToken.updateMany({ where: { userId: id, consumedAt: null }, data: { consumedAt: now } });
      await tx.impersonationSession.updateMany({
        where: { OR: [{ operatorId: id }, { targetUserId: id }], endedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
    });
  }

  async alterarSenha(id: number, restauranteId: number, dto: AlterarSenhaDto, operator: Operator) {
    const target = await this.findUsuarioOrFail(id, restauranteId);
    this.authorize(operator, restauranteId, target);
    const hashed = await bcrypt.hash(dto.novaSenha, 10);
    await this.rotatePassword(id, restauranteId, target, hashed);
    return { message: 'Senha alterada com sucesso' };
  }

  async resetarSenha(id: number, restauranteId: number, operator: Operator) {
    const target = await this.findUsuarioOrFail(id, restauranteId);
    this.authorize(operator, restauranteId, target);
    const novaSenha = randomBytes(24).toString('base64url');
    const hashed = await bcrypt.hash(novaSenha, 10);
    await this.rotatePassword(id, restauranteId, target, hashed);
    return { novaSenha };
  }

  async deletar(id: number, restauranteId: number, operator: Operator) {
    const target = await this.findUsuarioOrFail(id, restauranteId);
    this.authorize(operator, restauranteId, target);
    const where = this.guardedWhere(id, restauranteId, target);

    try {
      const deleted = await this.prisma.usuario.deleteMany({ where });
      if (deleted.count !== 1) throw new ConflictException('Usuário protegido não pode ser excluído');
      return { message: 'Usuário deletado com sucesso', desativado: false };
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2003') throw error;
      const deactivated = await this.prisma.usuario.updateMany({ where, data: { ativo: false } });
      if (deactivated.count !== 1) throw new ConflictException('Usuário protegido não pode ser excluído');
      return { message: 'Usuário possui histórico e foi desativado.', desativado: true };
    }
  }
}
