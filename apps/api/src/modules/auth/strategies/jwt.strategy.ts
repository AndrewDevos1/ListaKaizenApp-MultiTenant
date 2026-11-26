import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../../prisma/prisma.service';

export interface JwtPayload {
  sub: number;
  email: string;
  role: string;
  restauranteId: number | null;
  impersonationSessionId?: number;
  operatorId?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET', 'dev-secret-change-me'),
    });
  }

  async validate(payload: JwtPayload) {
    const user = await this.prisma.usuario.findUnique({
      where: { id: payload.sub },
    });

    if (!user || !user.ativo) {
      throw new UnauthorizedException('Usuário não encontrado ou inativo');
    }

    if (!user.aprovado) {
      throw new UnauthorizedException('Usuário aguardando aprovação');
    }

    if (user.role === 'SUPPLIER' && (!user.restauranteId || !await this.prisma.fornecedorAcesso.findFirst({ where: { usuarioId: user.id, restauranteId: user.restauranteId, status: 'APROVADO', fornecedor: { ativo: true, restauranteId: user.restauranteId } }, select: { id: true } }))) {
      throw new UnauthorizedException('Acesso de fornecedor inválido');
    }

    if (payload.impersonationSessionId) {
      if ((user.role !== 'ADMIN' && user.role !== 'COLLABORATOR') || user.restauranteId == null) {
        throw new UnauthorizedException('Alvo sem autorização para personificação');
      }
      const session = await this.prisma.impersonationSession.findFirst({
        where: {
          id: payload.impersonationSessionId,
          operatorId: payload.operatorId,
          targetUserId: user.id,
          restauranteId: user.restauranteId,
          endedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
      });
      if (!session) throw new UnauthorizedException('Sessão de personificação revogada');
      const operator = await this.prisma.usuario.findUnique({ where: { id: session.operatorId } });
      if (!operator?.ativo || !operator.aprovado || operator.role !== 'SUPER_ADMIN') {
        throw new UnauthorizedException('Operador sem autorização');
      }
    }

    return {
      id: user.id,
      email: user.email,
      nome: user.nome,
      role: user.role,
      restauranteId: user.restauranteId,
      impersonationSessionId: payload.impersonationSessionId,
      operatorId: payload.operatorId,
      impersonating: Boolean(payload.impersonationSessionId),
    };
  }
}
