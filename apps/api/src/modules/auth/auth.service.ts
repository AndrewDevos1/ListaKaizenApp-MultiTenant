import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { SaveNavbarLayoutDto } from './dto/save-navbar-layout.dto';
import { SaveNavbarStyleDto } from './dto/save-navbar-style.dto';

type NavbarLayout = {
  hiddenGroupIds: string[];
  hiddenItemKeys: string[];
};

type NavbarLayoutMap = Record<UserRole, NavbarLayout>;
type NavbarStyle = 'current' | 'next';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
  ) {}

  private createDefaultNavbarLayoutMap(): NavbarLayoutMap {
    return {
      [UserRole.SUPER_ADMIN]: { hiddenGroupIds: [], hiddenItemKeys: [] },
      [UserRole.ADMIN]: { hiddenGroupIds: [], hiddenItemKeys: [] },
      [UserRole.COLLABORATOR]: { hiddenGroupIds: [], hiddenItemKeys: [] },
      [UserRole.SUPPLIER]: { hiddenGroupIds: [], hiddenItemKeys: [] },
      [UserRole.CONTADOR]: { hiddenGroupIds: [], hiddenItemKeys: [] },
    };
  }

  private normalizeStringArray(values: unknown): string[] {
    if (!Array.isArray(values)) return [];
    const normalized = values
      .map((value) => (typeof value === 'string' ? value.trim() : ''))
      .filter((value) => value.length > 0);
    return [...new Set(normalized)];
  }

  private normalizeNavbarStyle(value: unknown): NavbarStyle {
    return value === 'next' ? 'next' : 'current';
  }

  async getNavbarLayouts(): Promise<NavbarLayoutMap> {
    const rows = await this.prisma.navbarLayout.findMany({
      select: {
        role: true,
        hiddenGroupIds: true,
        hiddenItemKeys: true,
      },
    });

    const layouts = this.createDefaultNavbarLayoutMap();

    rows.forEach((row) => {
      const role = row.role;
      if (!(role in layouts)) return;

      layouts[role] = {
        hiddenGroupIds: this.normalizeStringArray(row.hiddenGroupIds),
        hiddenItemKeys: this.normalizeStringArray(row.hiddenItemKeys),
      };
    });

    return layouts;
  }

  async saveNavbarLayout(currentRole: UserRole, dto: SaveNavbarLayoutDto) {
    const targetRole =
      currentRole === UserRole.SUPER_ADMIN
        ? (dto.role ?? UserRole.SUPER_ADMIN)
        : currentRole;

    if (currentRole !== UserRole.SUPER_ADMIN && dto.role && dto.role !== currentRole) {
      throw new UnauthorizedException('Apenas SUPER_ADMIN pode alterar layout de outras roles');
    }

    const hiddenGroupIds = this.normalizeStringArray(dto.hiddenGroupIds);
    const hiddenItemKeys = this.normalizeStringArray(dto.hiddenItemKeys);

    await this.prisma.navbarLayout.upsert({
      where: { role: targetRole },
      create: {
        role: targetRole,
        hiddenGroupIds,
        hiddenItemKeys,
      },
      update: {
        hiddenGroupIds,
        hiddenItemKeys,
      },
    });

    return {
      message: 'Layout do navbar salvo com sucesso',
      layouts: await this.getNavbarLayouts(),
    };
  }

  async getNavbarStyle(userId: number) {
    const row = await this.prisma.usuarioNavbarEstilo.findUnique({
      where: { usuarioId: userId },
      select: { style: true },
    });

    const style = this.normalizeNavbarStyle(row?.style);
    return { style };
  }

  async saveNavbarStyle(userId: number, dto: SaveNavbarStyleDto) {
    const style = this.normalizeNavbarStyle(dto.style);

    await this.prisma.usuarioNavbarEstilo.upsert({
      where: { usuarioId: userId },
      create: {
        usuarioId: userId,
        style,
      },
      update: {
        style,
      },
    });

    return {
      message: 'Estilo de navbar salvo com sucesso',
      style,
    };
  }

  async register(dto: RegisterDto) {
    const senha = await bcrypt.hash(dto.senha, 10);

    try {
      return await this.prisma.$transaction(async (tx) => {
        let convite: { restauranteId: number | null; role: UserRole } | null = null;
        let conviteFornecedor: { id: number; fornecedorId: number; restauranteId: number } | null = null;
        if (dto.conviteFornecedorToken) {
          const token = await tx.fornecedorConvite.findUnique({ where: { token: dto.conviteFornecedorToken } });
          if (!token || token.usadoEm || token.revogadoEm || token.expiraEm <= new Date() || token.email !== dto.email) {
            throw new BadRequestException('Cadastro requer convite válido');
          }
          const consumed = await tx.fornecedorConvite.updateMany({
            where: { id: token.id, usadoEm: null, revogadoEm: null, expiraEm: { gt: new Date() } },
            data: { usadoEm: new Date() },
          });
          if (consumed.count !== 1) throw new ConflictException('Convite já utilizado');
          conviteFornecedor = token;
        } else if (dto.conviteToken) {
          const token = await tx.conviteToken.findUnique({ where: { token: dto.conviteToken } });
          if (!token || token.usado || token.expiresAt <= new Date() || (token.email && token.email !== dto.email)) {
            throw new BadRequestException('Cadastro requer convite válido');
          }

          const consumed = await tx.conviteToken.updateMany({
            where: { id: token.id, usado: false, expiresAt: { gt: new Date() } },
            data: { usado: true },
          });
          if (consumed.count !== 1) {
            throw new ConflictException('Convite já utilizado');
          }
          convite = token;
        } else {
          throw new BadRequestException('Cadastro requer convite válido');
        }

        const existing = await tx.usuario.findUnique({ where: { email: dto.email } });
        if (existing) throw new BadRequestException('Cadastro requer convite válido');
        if (dto.username && await tx.usuario.findUnique({ where: { username: dto.username } })) {
          throw new BadRequestException('Cadastro requer convite válido');
        }

        const user = await tx.usuario.create({
          data: {
            nome: dto.nome,
            email: dto.email,
            username: dto.username,
            senha,
            restauranteId: conviteFornecedor?.restauranteId ?? convite?.restauranteId ?? null,
            ...(conviteFornecedor ? { role: UserRole.SUPPLIER, aprovado: false } : convite ? { role: convite.role, aprovado: true } : {}),
          },
        });
        if (conviteFornecedor) {
          const acesso = await tx.fornecedorAcesso.create({ data: { usuarioId: user.id, fornecedorId: conviteFornecedor.fornecedorId, conviteId: conviteFornecedor.id, restauranteId: conviteFornecedor.restauranteId } });
          await tx.appLog.create({ data: { acao: 'FORNECEDOR_CONVITE_CONSUMIDO', entidade: 'FornecedorAcesso', entidadeId: acesso.id, restauranteId: conviteFornecedor.restauranteId, usuarioId: user.id, detalhes: { fornecedorId: conviteFornecedor.fornecedorId, conviteId: conviteFornecedor.id } } });
        }

        return {
          message: convite
            ? 'Registro realizado com sucesso. Sua conta já está aprovada.'
            : 'Registro realizado com sucesso. Aguarde aprovação do administrador.',
          user: { id: user.id, nome: user.nome, email: user.email },
        };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Cadastro requer convite válido');
      }
      throw error;
    }
  }

  async login(dto: LoginDto) {
    const users = await this.prisma.usuario.findMany({
      where: { OR: [{ email: dto.email }, { username: dto.email }] },
      take: 2,
    });
    if (users.length !== 1) {
      throw new UnauthorizedException('Credenciais inválidas');
    }
    const [user] = users;

    if (!user.ativo) {
      throw new UnauthorizedException('Usuário desativado');
    }

    if (!user.aprovado) {
      throw new UnauthorizedException('Usuário aguardando aprovação do administrador');
    }

    if (user.role === UserRole.SUPPLIER && (!user.restauranteId || !await this.prisma.fornecedorAcesso.findFirst({ where: { usuarioId: user.id, restauranteId: user.restauranteId, status: 'APROVADO', fornecedor: { ativo: true, restauranteId: user.restauranteId } }, select: { id: true } }))) {
      throw new UnauthorizedException('Acesso de fornecedor inválido');
    }

    const passwordValid = await bcrypt.compare(dto.senha, user.senha);
    if (!passwordValid) {
      throw new UnauthorizedException('Credenciais inválidas');
    }

    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      restauranteId: user.restauranteId,
    };

    return {
      accessToken: this.jwtService.sign(payload),
      user: {
        id: user.id,
        nome: user.nome,
        email: user.email,
        role: user.role,
        restauranteId: user.restauranteId,
        avatarUrl: user.avatarUrl ?? null,
        modulos: user.restauranteId
          ? await this.prisma.restaurante.findUnique({
              where: { id: user.restauranteId },
              select: {
                moduloPonto: true,
                moduloFuncionarios: true,
                moduloCatalogoFornecedor: true,
              },
            })
          : null,
      },
    };
  }

  private authResponse(user: { id: number; nome: string; email: string; role: UserRole; restauranteId: number | null; avatarUrl: string | null }, extras: Record<string, unknown> = {}) {
    return {
      accessToken: this.jwtService.sign(
        { sub: user.id, email: user.email, role: user.role, restauranteId: user.restauranteId, ...extras },
        extras.impersonationSessionId ? { expiresIn: '15m' } : undefined,
      ),
      user: { id: user.id, nome: user.nome, email: user.email, role: user.role, restauranteId: user.restauranteId, avatarUrl: user.avatarUrl, impersonating: Boolean(extras.impersonationSessionId) },
    };
  }

  async startImpersonation(operatorId: number, targetUserId: number, restauranteId: number, impersonating = false) {
    if (impersonating) throw new ForbiddenException('Personificação em cadeia não permitida');
    return this.prisma.$transaction(async (tx) => {
      const [operator, target] = await Promise.all([
        tx.usuario.findUnique({ where: { id: operatorId } }),
        tx.usuario.findFirst({ where: { id: targetUserId, restauranteId, ativo: true, aprovado: true } }),
      ]);
      if (!operator || operator.role !== UserRole.SUPER_ADMIN || !operator.ativo || !operator.aprovado) throw new ForbiddenException('Apenas SUPER_ADMIN ativo pode personificar');
      if (!target || (target.role !== UserRole.ADMIN && target.role !== UserRole.COLLABORATOR)) throw new NotFoundException('Usuário alvo não encontrado');
      const expiresAt = new Date(Date.now() + 15 * 60_000);
      const session = await tx.impersonationSession.create({ data: { operatorId, targetUserId, restauranteId, expiresAt } });
      await tx.appLog.create({ data: { acao: 'IMPERSONATION_STARTED', entidade: 'ImpersonationSession', entidadeId: session.id, restauranteId, usuarioId: operatorId, detalhes: { targetUserId } } });
      return this.authResponse(target, { impersonationSessionId: session.id, operatorId });
    });
  }

  async endImpersonation(sessionId: number, operatorId: number) {
    return this.prisma.$transaction(async (tx) => {
      const session = await tx.impersonationSession.findFirst({ where: { id: sessionId, operatorId } });
      if (!session) throw new UnauthorizedException('Sessão de personificação inválida');
      const operator = await tx.usuario.findFirst({ where: { id: operatorId, role: UserRole.SUPER_ADMIN, ativo: true, aprovado: true } });
      if (!operator) throw new UnauthorizedException('Operador não encontrado');
      const now = new Date();
      const revoked = await tx.impersonationSession.updateMany({
        where: { id: session.id, endedAt: null, revokedAt: null },
        data: { endedAt: now, revokedAt: now },
      });
      if (revoked.count) {
        await tx.appLog.create({ data: { acao: 'IMPERSONATION_ENDED', entidade: 'ImpersonationSession', entidadeId: session.id, restauranteId: session.restauranteId, usuarioId: operatorId, detalhes: { targetUserId: session.targetUserId } } });
      }
      return this.authResponse(operator);
    });
  }

  async logout(impersonationSessionId?: number, operatorId?: number) {
    if (impersonationSessionId && operatorId) {
      await this.endImpersonation(impersonationSessionId, operatorId);
    }
  }

  async getProfile(userId: number, impersonating = false) {
    const user = await this.prisma.usuario.findUnique({
      where: { id: userId },
      include: { restaurante: true },
    });

    if (!user) {
      throw new UnauthorizedException('Usuário não encontrado');
    }
    if (!user.ativo || !user.aprovado) throw new UnauthorizedException('Usuário sem acesso');
    if (user.role === UserRole.SUPPLIER && (!user.restauranteId || !await this.prisma.fornecedorAcesso.findFirst({ where: { usuarioId: user.id, restauranteId: user.restauranteId, status: 'APROVADO', fornecedor: { ativo: true, restauranteId: user.restauranteId } }, select: { id: true } }))) {
      throw new UnauthorizedException('Acesso de fornecedor inválido');
    }

    return {
      id: user.id,
      nome: user.nome,
      email: user.email,
      username: user.username,
      role: user.role,
      aprovado: user.aprovado,
      avatarUrl: user.avatarUrl ?? null,
      restauranteId: user.restauranteId,
      restaurante: user.restaurante
        ? { id: user.restaurante.id, nome: user.restaurante.nome }
        : null,
      impersonating,
      modulos: user.restaurante
        ? {
            moduloPonto: user.restaurante.moduloPonto,
            moduloFuncionarios: user.restaurante.moduloFuncionarios,
            moduloCatalogoFornecedor: user.restaurante.moduloCatalogoFornecedor,
          }
        : null,
    };
  }

  async updateProfile(userId: number, dto: UpdateProfileDto) {
    const user = await this.prisma.usuario.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Usuário não encontrado');

    // Check email uniqueness if changed
    if (dto.email !== user.email) {
      const existing = await this.prisma.usuario.findUnique({ where: { email: dto.email } });
      if (existing) throw new ConflictException('Email já cadastrado');
    }

    // Check username uniqueness if changed
    if (dto.username && dto.username !== user.username) {
      const existing = await this.prisma.usuario.findUnique({ where: { username: dto.username } });
      if (existing) throw new ConflictException('Username já em uso');
    }

    const updated = await this.prisma.usuario.update({
      where: { id: userId },
      data: { nome: dto.nome, email: dto.email, username: dto.username ?? null },
    });

    return {
      message: 'Perfil atualizado com sucesso',
      user: { id: updated.id, nome: updated.nome, email: updated.email, username: updated.username },
    };
  }

  async updateAvatar(usuarioId: number, avatarBase64: string): Promise<void> {
    // Limit size: base64 of 200x200 JPEG ~= 15-30KB, reject if > 200KB
    if (avatarBase64.length > 200000) {
      throw new BadRequestException('Imagem muito grande. Máximo 200KB após compressão.');
    }
    await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { avatarUrl: avatarBase64 },
    });
  }

  async removeAvatar(usuarioId: number): Promise<void> {
    await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { avatarUrl: null },
    });
  }

  async changePassword(userId: number, dto: ChangePasswordDto) {
    const user = await this.prisma.usuario.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException('Usuário não encontrado');
    }

    const passwordValid = await bcrypt.compare(dto.senhaAtual, user.senha);
    if (!passwordValid) {
      throw new BadRequestException('Senha atual incorreta');
    }

    const hashedPassword = await bcrypt.hash(dto.novaSenha, 10);

    await this.prisma.usuario.update({
      where: { id: userId },
      data: { senha: hashedPassword },
    });

    return { message: 'Senha alterada com sucesso' };
  }
}
