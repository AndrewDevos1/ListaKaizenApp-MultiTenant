import { Sessions, sessionInfo } from './session';
import type { Response } from 'express';
import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomBytes, createHash } from 'crypto';
import { EmailService } from '../email/email.service';
import { AuthEmailOutboxService } from '../email/auth-email-outbox.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { RegisterRestaurantDto } from './dto/register-restaurant.dto';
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
type NavbarActor = { id: number; role: UserRole; restauranteId: number | null; impersonating?: boolean; operatorId?: number; impersonationSessionId?: number };

@Injectable()
export class AuthService {
  readonly sessions: Sessions;
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private emailService?: EmailService,
    private outbox?: AuthEmailOutboxService,
  ) { this.sessions = new Sessions(prisma, jwtService); }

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

  private async validateNavbarActor(tx: Prisma.TransactionClient, actor: NavbarActor) {
    if (!Number.isInteger(actor?.id) || actor.id <= 0) throw new ForbiddenException('Contexto inválido');
    const assisted = Boolean(actor.impersonating || actor.impersonationSessionId || actor.operatorId);
    if (assisted) {
      if (!actor.impersonating || !Number.isInteger(actor.impersonationSessionId) || !Number.isInteger(actor.operatorId) ||
        actor.impersonationSessionId! <= 0 || actor.operatorId! <= 0) throw new ForbiddenException('Personificação inválida');
      // Credential revocation locks the operator before sessions; keep this order.
      await tx.$queryRaw`SELECT "id" FROM "usuarios" WHERE "id" = ${actor.operatorId} FOR UPDATE`;
    }
    await tx.$queryRaw`SELECT "id" FROM "usuarios" WHERE "id" = ${actor.id} FOR UPDATE`;
    const target = await tx.usuario.findUnique({ where: { id: actor.id } });
    if (!target?.ativo || !target.aprovado || target.role !== actor.role || target.restauranteId !== actor.restauranteId ||
      (target.emailVerificationRequired && !target.emailVerifiedAt)) throw new ForbiddenException('Contexto inválido');

    if (actor.impersonating || actor.impersonationSessionId || actor.operatorId) {
      if (!actor.impersonating || !actor.impersonationSessionId || !actor.operatorId ||
        !['ADMIN', 'COLLABORATOR'].includes(target.role) || target.restauranteId == null) throw new ForbiddenException('Personificação inválida');
      // Lock session to serialize end/revoke with the preference mutation.
      await tx.$queryRaw`SELECT "id" FROM "impersonation_sessions" WHERE "id" = ${actor.impersonationSessionId} FOR UPDATE`;
      const session = await tx.impersonationSession.findFirst({ where: {
        id: actor.impersonationSessionId, operatorId: actor.operatorId, targetUserId: actor.id,
        restauranteId: target.restauranteId, endedAt: null, revokedAt: null, expiresAt: { gt: new Date() },
      } });
      if (!session) throw new ForbiddenException('Personificação inválida');
      const operator = await tx.usuario.findUnique({ where: { id: actor.operatorId } });
      if (!operator?.ativo || !operator.aprovado || operator.role !== 'SUPER_ADMIN' ||
        (operator.emailVerificationRequired && !operator.emailVerifiedAt)) throw new ForbiddenException('Personificação inválida');
    }
    return target;
  }

  async getNavbarStyle(actor: NavbarActor) {
    return this.prisma.$transaction(async tx => {
      await this.validateNavbarActor(tx, actor);
      const row = await tx.usuarioNavbarEstilo.findUnique({ where: { usuarioId: actor.id }, select: { style: true } });
      return { style: this.normalizeNavbarStyle(row?.style) };
    });
  }

  async saveNavbarStyle(actor: NavbarActor, dto: SaveNavbarStyleDto) {
    if (dto?.style !== 'current' && dto?.style !== 'next') throw new BadRequestException('Estilo inválido');
    const style = dto.style;
    await this.prisma.$transaction(async tx => {
      const target = await this.validateNavbarActor(tx, actor);
      await tx.usuarioNavbarEstilo.upsert({
        where: { usuarioId: target.id }, create: { usuarioId: target.id, style }, update: { style },
      });
      await tx.appLog.create({ data: {
        acao: 'NAVBAR_STYLE_UPDATED', entidade: 'UsuarioNavbarEstilo', entidadeId: target.id,
        usuarioId: target.id, restauranteId: target.restauranteId,
        ...(actor.impersonating ? { operatorId: actor.operatorId, impersonationSessionId: actor.impersonationSessionId } : {}),
        detalhes: { campo: 'style' },
      } });
    });
    return { message: 'Estilo de navbar salvo com sucesso', style };
  }

  async register(dto: RegisterDto) {
    this.validatePassword(dto.senha);
    const senha = await bcrypt.hash(dto.senha, 10);
    const origin = this.origin();
    try { this.emailService?.assertConfigured?.(); } catch { throw new BadRequestException('Envio de credenciais indisponível'); }
    if (!this.outbox) throw new BadRequestException('Envio de credenciais indisponível');
    const token = randomBytes(32).toString('hex');
    const ciphertext = this.outbox.encrypt(token);

    try {
      const result = await this.prisma.$transaction(async (tx) => {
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

        // Share the identifier lock with public registration and profile username changes.
        for (const identifier of [...new Set([dto.email.toLowerCase(), dto.username?.toLowerCase()].filter((value): value is string => Boolean(value)))].sort()) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${identifier}, 0))`;
        }
        const identifiers = [dto.email, dto.username].filter((value): value is string => Boolean(value));
        const existing = await tx.usuario.findFirst({ where: { OR: identifiers.flatMap(identifier => [
          { email: { equals: identifier, mode: 'insensitive' as const } },
          { username: { equals: identifier, mode: 'insensitive' as const } },
        ]) } });
        if (existing) throw new BadRequestException('Cadastro requer convite válido');

        const user = await tx.usuario.create({
          data: {
            nome: dto.nome,
            email: dto.email,
            username: dto.username,
            senha,
            emailVerificationRequired: true,
            restauranteId: conviteFornecedor?.restauranteId ?? convite?.restauranteId ?? null,
            ...(conviteFornecedor ? { role: UserRole.SUPPLIER, aprovado: false } : convite ? { role: convite.role, aprovado: true } : {}),
          },
        });
        if (conviteFornecedor) {
          const acesso = await tx.fornecedorAcesso.create({ data: { usuarioId: user.id, fornecedorId: conviteFornecedor.fornecedorId, conviteId: conviteFornecedor.id, restauranteId: conviteFornecedor.restauranteId } });
          await tx.appLog.create({ data: { acao: 'FORNECEDOR_CONVITE_CONSUMIDO', entidade: 'FornecedorAcesso', entidadeId: acesso.id, restauranteId: conviteFornecedor.restauranteId, usuarioId: user.id, detalhes: { fornecedorId: conviteFornecedor.fornecedorId, conviteId: conviteFornecedor.id } } });
        }
        const candidate = await tx.credentialToken.create({ data: {
          userId: user.id, purpose: 'EMAIL_VERIFY', email: user.email,
          credentialVersion: user.credentialVersion, digest: this.digest(token),
          expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
        } });
        await tx.authEmailOutbox.create({ data: {
          tokenId: candidate.id, userId: user.id, ciphertext, address: user.email,
          subject: 'Confirme seu e-mail no Gestão Kaizen', path: '/verify-email', origin,
        } });

        return {
          message: convite
            ? 'Registro realizado com sucesso. Sua conta já está aprovada.'
            : 'Registro realizado com sucesso. Aguarde aprovação do administrador.',
          user: { id: user.id, nome: user.nome, email: user.email },
        };
      });
      // Delivery starts only after commit; the durable outbox survives process death.
      void this.outbox.drain();
      return result;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Cadastro requer convite válido');
      }
      throw error;
    }
  }

  async registerRestaurant(dto: RegisterRestaurantDto, ip: string) {
    const response = { message: 'Se o cadastro puder ser concluído, enviaremos um link de confirmação por e-mail. Confira também a caixa de spam.' };
    const nome = dto.nome.trim();
    const email = dto.email.trim().toLowerCase();
    const restauranteNome = dto.restauranteNome.trim();
    if (nome.length < 2 || restauranteNome.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Confira os dados do cadastro');
    this.validatePassword(dto.senha);
    // ponytail: Railway's socket peer is a shared proxy, not the visitor. Keep shared IP,
    // address and global quotas until an authenticated ingress can supply a per-visitor IP.
    if (typeof ip !== 'string' || !ip ||
        !await this.allow(`restaurant:ip:${this.digest(ip)}`, 100, 60 * 60_000)) {
      throw new BadRequestException('Muitas tentativas. Tente novamente mais tarde');
    }
    if (!await this.allow(`restaurant:address:${this.digest(email)}`, 3, 24 * 60 * 60_000)) return response;
    if (await this.prisma.usuario.findFirst({ where: { OR: [{ email: { equals: email, mode: 'insensitive' } }, { username: { equals: email, mode: 'insensitive' } }] } })) return response;
    if (!await this.allow('restaurant:global', 80, 24 * 60 * 60_000)) {
      throw new BadRequestException('Muitas tentativas. Tente novamente mais tarde');
    }

    const origin = this.origin();
    try { this.emailService?.assertConfigured?.(); } catch { throw new BadRequestException('Envio de credenciais indisponível'); }
    if (!this.outbox) throw new BadRequestException('Envio de credenciais indisponível');
    const senha = await bcrypt.hash(dto.senha, 10);
    const token = randomBytes(32).toString('hex');
    const ciphertext = this.outbox.encrypt(token);
    try {
      const created = await this.prisma.$transaction(async tx => {
        // Serialize case-insensitive signups even when legacy email rows use mixed case.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 0))`;
        if (await tx.usuario.findFirst({ where: { OR: [{ email: { equals: email, mode: 'insensitive' } }, { username: { equals: email, mode: 'insensitive' } }] } })) return false;
        const restaurante = await tx.restaurante.create({ data: { nome: restauranteNome } });
        const user = await tx.usuario.create({ data: {
          nome, email, senha, role: UserRole.ADMIN, aprovado: true,
          emailVerificationRequired: true, restauranteId: restaurante.id,
        } });
        const candidate = await tx.credentialToken.create({ data: {
          userId: user.id, purpose: 'EMAIL_VERIFY', email,
          credentialVersion: user.credentialVersion, digest: this.digest(token),
          expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
        } });
        await tx.authEmailOutbox.create({ data: {
          tokenId: candidate.id, userId: user.id, ciphertext, address: email,
          subject: 'Confirme seu e-mail no Gestão Kaizen', path: '/verify-email', origin,
        } });
        return true;
      });
      if (!created) return response;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return response;
      throw error;
    }
    void this.outbox.drain();
    return response;
  }

  // Public registration does not collect a CNPJ.

  async login(dto: LoginDto, res?: Response) {
    const users = await this.prisma.usuario.findMany({
      where: { OR: [{ email: { equals: dto.email, mode: 'insensitive' } }, { username: dto.email }] },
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
    if (user.emailVerificationRequired && !user.emailVerifiedAt) throw new UnauthorizedException('Confirme seu e-mail antes de entrar');

    const sessao = await this.sessions.open(user, dto.manterConectado ? 0 : dto.inatividade ?? null, res);
    const payload = {
      sid: sessao.id,
      sub: user.id,
      email: user.email,
      role: user.role,
      restauranteId: user.restauranteId,
      credentialVersion: user.credentialVersion,
    };

    return {
      sessao,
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

  private authResponse(user: { id: number; nome: string; email: string; role: UserRole; restauranteId: number | null; avatarUrl: string | null; credentialVersion: number }, extras: Record<string, unknown> = {}) {
    return {
      accessToken: this.jwtService.sign(
        { sub: user.id, email: user.email, role: user.role, restauranteId: user.restauranteId, credentialVersion: user.credentialVersion, ...extras },
        extras.impersonationSessionId ? { expiresIn: '15m' } : undefined,
      ),
      user: { id: user.id, nome: user.nome, email: user.email, role: user.role, restauranteId: user.restauranteId, avatarUrl: user.avatarUrl, impersonating: Boolean(extras.impersonationSessionId), ...(extras.impersonationSessionId ? { impersonationSessionId: extras.impersonationSessionId } : {}) },
    };
  }

  async startImpersonation(operatorId: number, targetUserId: number, restauranteId: number, impersonating = false, operatorSid?: string) {
    if (impersonating) throw new ForbiddenException('Personificação em cadeia não permitida');
    return this.prisma.$transaction(async (tx) => {
      const [operator, target] = await Promise.all([
        tx.usuario.findUnique({ where: { id: operatorId } }),
        tx.usuario.findFirst({ where: { id: targetUserId, restauranteId, ativo: true, aprovado: true } }),
      ]);
      if (!operator || operator.role !== UserRole.SUPER_ADMIN || !operator.ativo || !operator.aprovado) throw new ForbiddenException('Apenas SUPER_ADMIN ativo pode personificar');
      if (!target || (target.role !== UserRole.ADMIN && target.role !== UserRole.COLLABORATOR) || (target.emailVerificationRequired && !target.emailVerifiedAt)) throw new NotFoundException('Usuário alvo não encontrado');
      const expiresAt = new Date(Date.now() + 15 * 60_000);
      const session = await tx.impersonationSession.create({ data: { operatorId, targetUserId, restauranteId, expiresAt } });
      await tx.appLog.create({ data: { acao: 'IMPERSONATION_STARTED', entidade: 'ImpersonationSession', entidadeId: session.id, restauranteId, usuarioId: operatorId, detalhes: { targetUserId } } });
      return this.authResponse(target, { operatorSid, impersonationSessionId: session.id, operatorId, operatorCredentialVersion: operator.credentialVersion });
    });
  }

  async endImpersonation(sessionId: number, operatorId: number, operatorSid?: string) {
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
      if (!operatorSid) return this.authResponse(operator);
      if (!revoked.count || session.expiresAt <= now) throw new UnauthorizedException();
      const sessao = await sessionInfo(tx, operatorSid, operator);
      return { ...this.authResponse(operator, { sid: operatorSid }), sessao };
    });
  }

  async logout(impersonationSessionId?: number, operatorId?: number) {
    if (impersonationSessionId && operatorId) {
      await this.endImpersonation(impersonationSessionId, operatorId);
    }
  }

  async getProfile(userId: number, impersonating = false, impersonationSessionId?: number) {
    const user = await this.prisma.usuario.findUnique({
      where: { id: userId },
      include: { restaurante: true },
    });

    if (!user) {
      throw new UnauthorizedException('Usuário não encontrado');
    }
    if (!user.ativo || !user.aprovado || (user.emailVerificationRequired && !user.emailVerifiedAt)) throw new UnauthorizedException('Usuário sem acesso');
    if (user.role === UserRole.SUPPLIER && (!user.restauranteId || !await this.prisma.fornecedorAcesso.findFirst({ where: { usuarioId: user.id, restauranteId: user.restauranteId, status: 'APROVADO', fornecedor: { ativo: true, restauranteId: user.restauranteId } }, select: { id: true } }))) {
      throw new UnauthorizedException('Acesso de fornecedor inválido');
    }

    return {
      id: user.id,
      nome: user.nome,
      email: user.email,
      emailVerifiedAt: user.emailVerifiedAt ?? null,
      emailVerificationRequired: user.emailVerificationRequired,
      username: user.username,
      role: user.role,
      aprovado: user.aprovado,
      avatarUrl: user.avatarUrl ?? null,
      restauranteId: user.restauranteId,
      restaurante: user.restaurante
        ? { id: user.restaurante.id, nome: user.restaurante.nome }
        : null,
      impersonating,
      ...(impersonating && impersonationSessionId ? { impersonationSessionId } : {}),
      modulos: user.restaurante
        ? {
            moduloPonto: user.restaurante.moduloPonto,
            moduloFuncionarios: user.restaurante.moduloFuncionarios,
            moduloCatalogoFornecedor: user.restaurante.moduloCatalogoFornecedor,
          }
        : null,
    };
  }

  private origin(): string {
    const raw = process.env.AUTH_PUBLIC_ORIGIN;
    if (!raw) throw new BadRequestException('Envio de credenciais indisponível');
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw Error();
      return url.origin;
    } catch {
      throw new BadRequestException('Envio de credenciais indisponível');
    }
  }

  private digest(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private validatePassword(password: string): void {
    if (typeof password !== 'string' || password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
      throw new BadRequestException('Senha deve ter pelo menos 6 caracteres e até 72 bytes');
    }
  }

  // Persistent counters are updated atomically; each key gets a rolling window.
  private async allow(key: string, maximum: number, durationMs: number): Promise<boolean> {
    const now = new Date();
    const cutoff = new Date(now.getTime() - durationMs);
    if (key === 'forgot:global' || key === 'verify-request:global' || key === 'restaurant:global') {
      // Retain one full day of windows; avoid unbounded storage for arbitrary IPs/addresses.
      try { await this.prisma.$executeRaw`DELETE FROM "auth_rate_limits" WHERE "window_start" < ${cutoff}`; } catch { /* Cleanup failure must not prevent rate limiting or issuance. */ }
    }
    const rows = await this.prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO "auth_rate_limits" ("key", "count", "window_start") VALUES (${key}, 1, ${now})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "auth_rate_limits"."window_start" < ${cutoff} THEN 1 ELSE "auth_rate_limits"."count" + 1 END,
        "window_start" = CASE WHEN "auth_rate_limits"."window_start" < ${cutoff} THEN ${now} ELSE "auth_rate_limits"."window_start" END
      RETURNING "count"`;
    return rows[0].count <= maximum;
  }

  private async issueToken(user: { id: number; email: string; credentialVersion: number }, purpose: string, address: string, path: string, subject: string, detachedDelivery = false, pendingOnly = false): Promise<void> {
    const origin = this.origin();
    try { this.emailService?.assertConfigured?.(); } catch { throw new BadRequestException('Envio de credenciais indisponível'); }
    if (!this.outbox) throw new BadRequestException('Envio de credenciais indisponível');
    const token = randomBytes(32).toString('hex');
    const ciphertext = this.outbox.encrypt(token);
    await this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "usuarios" WHERE "id" = ${user.id} FOR UPDATE`;
      const current = await tx.usuario.findUnique({ where: { id: user.id } });
      if (!current?.ativo || current.email !== user.email || current.credentialVersion !== user.credentialVersion || (pendingOnly && (!current.emailVerificationRequired || current.emailVerifiedAt))) throw new BadRequestException('Solicitação expirada');
      const candidate = await tx.credentialToken.create({ data: { userId: user.id, purpose, email: address, credentialVersion: user.credentialVersion,
        digest: this.digest(token), expiresAt: new Date(Date.now() + (purpose === 'RESET' ? 30 : 60 * 24) * 60_000) } });
      await tx.authEmailOutbox.create({ data: { tokenId: candidate.id, userId: user.id, ciphertext, address, subject, path, origin } });
    });
    // The committed row survives process death; polling resumes on restart.
    if (detachedDelivery) { void this.outbox.drain(); return; }
    await this.outbox.drain();
  }

  async forgotPassword(email: string, ip: string) {
    const started = Date.now();
    const response = { message: 'Se a conta existir, enviaremos instruções.' };
    if (typeof email !== 'string' || email.length > 254 || typeof ip !== 'string') return response;
    const key = this.digest(email.trim().toLowerCase());
    try {
      const ipAllowed = await this.allow(`forgot:ip:${this.digest(ip)}`, 10, 60 * 60_000);
      if (ipAllowed && await this.allow(`forgot:address:${key}`, 3, 60 * 60_000)) {
        const users = await this.prisma.usuario.findMany({ where: { OR: [{ email: { equals: email, mode: 'insensitive' } }, { username: email }] }, take: 2 });
        const user = users.length === 1 && users[0].email.toLowerCase() === email.toLowerCase() ? users[0] : null;
        if (user?.ativo && user.aprovado && await this.allow('forgot:global', 80, 24 * 60 * 60_000)) {
          await this.issueToken(user, 'RESET', user.email, '/reset-password', 'Redefinição de senha', true);
        }
      }
    } catch { Logger.warn('Password recovery issuance failed', AuthService.name); }
    // Reduce timing differences without delaying every request more than the provider timeout.
    const elapsed = Date.now() - started;
    if (elapsed < 350) await new Promise(resolve => setTimeout(resolve, 350 - elapsed));
    return response;
  }

  async requestVerification(email: string, ip: string) {
    const started = Date.now();
    const response = { message: 'Se a confirmação estiver pendente, enviaremos instruções.' };
    try {
      if (typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && typeof ip === 'string') {
        const normalizedEmail = email.trim().toLowerCase();
        if (await this.allow(`verify-request:ip:${this.digest(ip)}`, 10, 60 * 60_000) &&
            await this.allow(`verify-request:address:${this.digest(normalizedEmail)}`, 3, 60 * 60_000)) {
          const user = await this.prisma.usuario.findUnique({ where: { email: normalizedEmail } }) ??
            (email !== normalizedEmail ? await this.prisma.usuario.findUnique({ where: { email } }) : null);
          if (user?.ativo && user.emailVerificationRequired && !user.emailVerifiedAt &&
              await this.allow('verify-request:global', 80, 24 * 60 * 60_000)) {
            await this.issueToken(user, 'EMAIL_VERIFY', user.email, '/verify-email', 'Confirme seu e-mail no Gestão Kaizen', true, true);
          }
        }
      }
    } catch { Logger.warn('Verification issuance failed', AuthService.name); }
    const elapsed = Date.now() - started;
    if (elapsed < 350) await new Promise(resolve => setTimeout(resolve, 350 - elapsed));
    return response;
  }

  async requestEmailChange(userId: number, email: string, password: string, impersonating = false) {
    if (impersonating) throw new ForbiddenException('Credenciais indisponíveis durante personificação');
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new BadRequestException('E-mail inválido');
    if (!await this.allow(`email-reauth:${userId}`, 10, 60 * 60_000)) throw new UnauthorizedException('Credenciais inválidas');
    const user = await this.prisma.usuario.findUnique({ where: { id: userId } });
    if (!user?.ativo || !user.aprovado || !await bcrypt.compare(password || '', user.senha)) throw new UnauthorizedException('Credenciais inválidas');
    if (email === user.email || await this.prisma.usuario.findUnique({ where: { email } })) throw new BadRequestException('E-mail indisponível');
    if (!await this.allow(`email-change:${userId}`, 3, 60 * 60_000)) throw new BadRequestException('Tente novamente mais tarde');
    await this.issueToken(user, 'EMAIL_CHANGE', email, '/verify-email', 'Confirme seu novo e-mail');
    return { message: 'Verifique o novo e-mail para confirmar a alteração' };
  }

  // Public requestVerification is the resend path for unverified accounts.

  async verifyEmail(token: string) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new BadRequestException('Token inválido ou expirado');
    const record = await this.prisma.credentialToken.findUnique({ where: { digest: this.digest(token) } });
    if (!record || !['EMAIL_VERIFY', 'EMAIL_CHANGE'].includes(record.purpose) || record.consumedAt || record.expiresAt <= new Date()) throw new BadRequestException('Token inválido ou expirado');
    let previous: string | null;
    try {
      previous = await this.prisma.$transaction(async tx => {
      if (record.purpose === 'EMAIL_CHANGE') {
        const identifier = record.email.toLowerCase();
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${identifier}, 0))`;
        if (await tx.usuario.findFirst({ where: { id: { not: record.userId }, OR: [
          { email: { equals: identifier, mode: 'insensitive' } },
          { username: { equals: identifier, mode: 'insensitive' } },
        ] } })) throw new BadRequestException('Token inválido ou expirado');
      }
      await tx.$queryRaw`SELECT "id" FROM "usuarios" WHERE "id" = ${record.userId} FOR UPDATE`;
      const consumed = await tx.credentialToken.updateMany({ where: { id: record.id, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
      if (consumed.count !== 1) throw new BadRequestException('Token inválido ou expirado');
      const user = await tx.usuario.findUnique({ where: { id: record.userId } });
      if (!user?.ativo || (record.purpose === 'EMAIL_CHANGE' && !user.aprovado) || user.credentialVersion !== record.credentialVersion ||
        (record.purpose === 'EMAIL_VERIFY' && user.email !== record.email)) throw new BadRequestException('Token inválido ou expirado');
      const changed = await tx.usuario.updateMany({ where: { id: user.id, email: user.email, ativo: true, credentialVersion: record.credentialVersion },
        data: { ...(record.purpose === 'EMAIL_CHANGE' ? { email: record.email, credentialVersion: { increment: 1 } } : {}), emailVerifiedAt: new Date() } });
      if (changed.count !== 1) throw new BadRequestException('Token inválido ou expirado');
      await tx.credentialToken.updateMany({ where: { userId: user.id, consumedAt: null }, data: { consumedAt: new Date() } });
      if (record.purpose === 'EMAIL_CHANGE') await tx.impersonationSession.updateMany({ where: { OR: [{ operatorId: user.id }, { targetUserId: user.id }], revokedAt: null }, data: { revokedAt: new Date() } });
      return record.purpose === 'EMAIL_CHANGE' ? user.email : null;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new BadRequestException('Token inválido ou expirado');
      throw error;
    }
    if (previous) try { await this.emailService?.send(previous, 'E-mail alterado', '<p>Seu endereço de e-mail foi alterado. Se não foi você, contate o suporte.</p>'); } catch { /* committed change stays valid */ }
    return { message: 'E-mail confirmado com sucesso' };
  }

  async resetPassword(token: string, password: string) {
    this.validatePassword(password);
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new BadRequestException('Token inválido ou expirado');
    const record = await this.prisma.credentialToken.findUnique({ where: { digest: this.digest(token) } });
    if (!record || record.purpose !== 'RESET' || record.consumedAt || record.expiresAt <= new Date()) throw new BadRequestException('Token inválido ou expirado');
    const hash = await bcrypt.hash(password, 10);
    const changed = await this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "usuarios" WHERE "id" = ${record.userId} FOR UPDATE`;
      const consumed = await tx.credentialToken.updateMany({ where: { id: record.id, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
      if (consumed.count !== 1) throw new BadRequestException('Token inválido ou expirado');
      const updated = await tx.usuario.updateMany({ where: { id: record.userId, email: record.email, ativo: true, aprovado: true, credentialVersion: record.credentialVersion },
        data: { senha: hash, credentialVersion: { increment: 1 } } });
      if (updated.count !== 1) throw new BadRequestException('Token inválido ou expirado');
      await tx.credentialToken.updateMany({ where: { userId: record.userId, consumedAt: null }, data: { consumedAt: new Date() } });
      await tx.impersonationSession.updateMany({ where: { OR: [{ operatorId: record.userId }, { targetUserId: record.userId }], revokedAt: null }, data: { revokedAt: new Date() } });
      return true;
    });
    return changed ? { message: 'Senha redefinida com sucesso' } : undefined;
  }

  async updateProfile(userId: number, dto: UpdateProfileDto, impersonating = false) {
    const user = await this.prisma.usuario.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Usuário não encontrado');

    if (impersonating) throw new ForbiddenException('Credenciais indisponíveis durante personificação');
    if (dto.email !== user.email) throw new BadRequestException('Use confirmação para alterar e-mail');

    const updated = await this.prisma.$transaction(async tx => {
      if (dto.username && dto.username !== user.username) {
        const identifier = dto.username.toLowerCase();
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${identifier}, 0))`;
        const existing = await tx.usuario.findFirst({ where: { id: { not: userId }, OR: [
          { username: { equals: identifier, mode: 'insensitive' } },
          { email: { equals: identifier, mode: 'insensitive' } },
        ] } });
        if (existing) throw new ConflictException('Username já em uso');
      }
      return tx.usuario.update({ where: { id: userId }, data: { nome: dto.nome, username: dto.username ?? null } });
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

  async changePassword(userId: number, dto: ChangePasswordDto, impersonating = false) {
    if (impersonating) throw new ForbiddenException('Credenciais indisponíveis durante personificação');
    this.validatePassword(dto.novaSenha);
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

    await this.prisma.$transaction(async tx => {
      const updated = await tx.usuario.updateMany({ where: { id: userId, credentialVersion: user.credentialVersion, ativo: true, aprovado: true },
        data: { senha: hashedPassword, credentialVersion: { increment: 1 } } });
      if (updated.count !== 1) throw new UnauthorizedException('Credenciais alteradas');
      await tx.credentialToken.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: new Date() } });
      await tx.impersonationSession.updateMany({ where: { OR: [{ operatorId: userId }, { targetUserId: userId }], revokedAt: null }, data: { revokedAt: new Date() } });
    });
    try { await this.emailService?.send(user.email, 'Senha alterada', '<p>Sua senha foi alterada. Se não foi você, contate o suporte.</p>'); } catch { /* alert failure must not roll back credentials */ }
    return { message: 'Senha alterada com sucesso' };
  }
}
