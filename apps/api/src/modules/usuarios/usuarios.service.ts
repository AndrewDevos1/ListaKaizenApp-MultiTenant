import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { FilterUsuariosDto } from './dto/filter-usuarios.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpdateUsuarioDto } from './dto/update-usuario.dto';
import { CriarUsuarioDto } from './dto/criar-usuario.dto';
import { AlterarSenhaDto } from './dto/alterar-senha.dto';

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

  async aprovar(id: number, restauranteId: number) {
    await this.findUsuarioOrFail(id, restauranteId);

    return this.prisma.usuario.update({
      where: { id },
      data: { aprovado: true },
      select: {
        id: true,
        nome: true,
        email: true,
        role: true,
        aprovado: true,
        ativo: true,
      },
    });
  }

  async desativar(id: number, restauranteId: number) {
    await this.findUsuarioOrFail(id, restauranteId);

    return this.prisma.usuario.update({
      where: { id },
      data: { ativo: false },
      select: {
        id: true,
        nome: true,
        email: true,
        role: true,
        aprovado: true,
        ativo: true,
      },
    });
  }

  async update(id: number, restauranteId: number, dto: UpdateUsuarioDto) {
    if (dto.email !== undefined) throw new BadRequestException('Alteração direta de e-mail indisponível');
    await this.findUsuarioOrFail(id, restauranteId);

    const data: any = {};
    if (dto.nome !== undefined) data.nome = dto.nome;
    if (dto.username !== undefined) data.username = dto.username;
    if (dto.role !== undefined) data.role = dto.role;

    return this.prisma.usuario.update({
      where: { id },
      data,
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
  }

  async updateRole(id: number, restauranteId: number, dto: UpdateRoleDto) {
    await this.findUsuarioOrFail(id, restauranteId);

    return this.prisma.usuario.update({
      where: { id },
      data: { role: dto.role },
      select: {
        id: true,
        nome: true,
        email: true,
        role: true,
        aprovado: true,
        ativo: true,
      },
    });
  }

  async criar(restauranteId: number, dto: CriarUsuarioDto) {
    const existing = await this.prisma.usuario.findUnique({
      where: { email: dto.email },
    });
    if (existing) throw new ConflictException('E-mail já cadastrado');

    if (dto.username) {
      const existingUsername = await this.prisma.usuario.findUnique({
        where: { username: dto.username },
      });
      if (existingUsername) throw new ConflictException('Username já em uso');
    }

    const hashedPassword = await bcrypt.hash(dto.senha, 10);

    return this.prisma.usuario.create({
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
  }

  private async rotatePassword(id: number, hashed: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({ where: { id }, data: { senha: hashed, credentialVersion: { increment: 1 } } });
      const now = new Date();
      await tx.credentialToken.updateMany({ where: { userId: id, consumedAt: null }, data: { consumedAt: now } });
      await tx.impersonationSession.updateMany({
        where: { OR: [{ operatorId: id }, { targetUserId: id }], endedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
    });
  }

  async alterarSenha(id: number, restauranteId: number, dto: AlterarSenhaDto) {
    await this.findUsuarioOrFail(id, restauranteId);
    const hashed = await bcrypt.hash(dto.novaSenha, 10);
    await this.rotatePassword(id, hashed);
    return { message: 'Senha alterada com sucesso' };
  }

  async resetarSenha(id: number, restauranteId: number) {
    await this.findUsuarioOrFail(id, restauranteId);
    const novaSenha = randomBytes(24).toString('base64url');
    const hashed = await bcrypt.hash(novaSenha, 10);
    await this.rotatePassword(id, hashed);
    return { novaSenha };
  }

  async deletar(id: number, restauranteId: number) {
    await this.findUsuarioOrFail(id, restauranteId);
    const where = { id, restauranteId, role: { not: UserRole.SUPER_ADMIN } };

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
