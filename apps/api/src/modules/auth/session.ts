import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Prisma, SessaoAcesso, Usuario } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import type { JwtPayload, JwtStrategy } from './strategies/jwt.strategy';
import { PrismaService } from '../../prisma/prisma.service';

type Actor = { id: number; restauranteId: number | null; role: string; credentialVersion: number };
type Row = Pick<SessaoAcesso, 'revogadaEm' | 'expiraEm' | 'ultimaAtividade' | 'usuarioId' | 'restauranteId' | 'credentialVersion'> & { role: string };
const lifetime = 90 * 86400000;
const digest = (key: string) => createHash('sha256').update(key).digest('hex');
const tenantKey = (id: number | null) => `restaurante:${id}`;

export function policy(pessoal: number | null, restaurante: number | null, global: number | null) {
  // Overrides históricos não têm precedência sobre a política administrativa.
  void pessoal;
  if (restaurante !== null) return { minutos: restaurante, origem: 'restaurante' } as const;
  return { minutos: global ?? 0, origem: 'global' } as const;
}

export function isValid(row: Row, user: Actor, minutos: number, now: number) {
  return !row.revogadaEm && row.usuarioId === user.id && row.restauranteId === user.restauranteId &&
    row.role === user.role && row.credentialVersion === user.credentialVersion && +row.expiraEm > now &&
    (minutos === 0 || +row.ultimaAtividade + minutos * 60000 > now);
}

async function defaults(db: Prisma.TransactionClient, id: number | null) {
  const keys = id ? ['global', tenantKey(id)] : ['global'];
  const values = await db.politicaSessao.findMany({ where: { chave: { in: keys } } });
  return {
    global: values.find(v => v.chave === 'global')?.minutos ?? 0,
    restaurante: values.find(v => v.chave === tenantKey(id))?.minutos ?? null,
  };
}

type Inicio = Pick<SessaoAcesso, 'ordem' | 'criadaEm'>;

// Em ordem de login. A saída antecipada retira só aquele aparelho da disputa.
export function transicao(entradas: Inicio[], ordem: number, agora: number) {
  const prazo = (item: Inicio) => +item.criadaEm + 60000;
  const encerrarAntes = entradas.reduce((limite, item) => prazo(item) <= agora ? item.ordem : limite, 0);
  const proxima = entradas.find(item => item.ordem > ordem);
  const atual = entradas.find(item => item.ordem === ordem);
  const anterior = entradas.some(item => item.ordem >= encerrarAntes && item.ordem < ordem);
  const aviso = proxima ? { tipo: 'anterior' as const, ate: prazo(proxima) }
    : atual && anterior ? { tipo: 'novo' as const, ate: prazo(atual) } : null;
  return { encerrarAntes, aviso };
}

// Consultas e renovações não atualizam a última interação.
export async function sessionInfo(db: Prisma.TransactionClient, id: string, user: Actor) {
  const [rows, rules] = await Promise.all([
    db.sessaoAcesso.findMany({
      where: { usuarioId: user.id, revogadaEm: null },
      orderBy: { ordem: 'asc' },
    }),
    defaults(db, user.restauranteId),
  ]);
  const servidor = Date.now();
  const valid = rows.filter(r => r.restauranteId === user.restauranteId && r.role === user.role &&
    r.credentialVersion === user.credentialVersion);
  // Decidir a substituição antes do timeout de inatividade, mesmo sem abas abertas.
  const row = valid.find(r => r.id === id);
  if (!row) throw new UnauthorizedException('Sessão encerrada');
  const { encerrarAntes } = transicao(valid, row.ordem, servidor);
  const rule = (r: SessaoAcesso) => policy(r.minutos, rules.restaurante, rules.global);
  const live = valid.filter(r => r.ordem >= encerrarAntes && isValid(r, user, rule(r).minutos, servidor));
  const expired = valid.filter(r => !live.includes(r));
  if (expired.length) {
    await db.sessaoAcesso.updateMany({
      where: { usuarioId: user.id, revogadaEm: null, OR: expired.map(r => ({
        id: r.id, ...(r.ordem < encerrarAntes ? {} : { ultimaAtividade: r.ultimaAtividade, minutos: r.minutos }),
      })) },
      data: { revogadaEm: new Date(servidor) },
    });
  }
  if (!live.includes(row)) throw new UnauthorizedException('Sessão encerrada');
  const { aviso } = transicao(live, row.ordem, servidor);
  return { id, ...rules, ...rule(row), aviso, pessoal: row.minutos, ultimaAtividade: +row.ultimaAtividade, servidor };
}

function device(agent: string) {
  const os = ['Android', 'iPhone', 'iPad', 'Windows', 'Macintosh', 'Linux'].find(x => agent.includes(x));
  const browser = ['Edg', 'Firefox', 'Chrome', 'Safari'].find(x => agent.includes(x + '/'));
  return [browser === 'Edg' ? 'Edge' : browser, os].filter(Boolean).join(' · ') || 'Outro dispositivo';
}
function readCookie(req: Request | undefined, name: string) {
  const value = req?.headers.cookie?.split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1);
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
}
const cookieName = (id: string) => `kaizen-renovar-${id}`;
const options = (res: Response) => ({
  httpOnly: true, path: '/api/v1/auth', sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production' || res.req.secure || res.req.headers['x-forwarded-proto'] === 'https',
});
export function clearRenewal(res: Response, id: string) {
  res.clearCookie(cookieName(id), options(res));
}

export class Sessions {
  constructor(private db: PrismaService, private jwt: JwtService) {}

  async open(user: Usuario, res?: Response) {
    const secret = randomBytes(32).toString('hex');
    // Identificador local de preferência. Nunca autentica ou renova o acesso.
    const deviceKey = readCookie(res?.req, 'kaizen-aparelho') ?? randomBytes(32).toString('hex');
    const aparelhoHash = digest(deviceKey);
    const previous = await this.db.sessaoAcesso.findFirst({
      where: { usuarioId: user.id, restauranteId: user.restauranteId, aparelhoHash },
      orderBy: { ordem: 'desc' }, select: { minutos: true, id: true },
    });
    const row = await this.db.sessaoAcesso.create({ data: {
      usuarioId: user.id, role: user.role, restauranteId: user.restauranteId, credentialVersion: user.credentialVersion,
      criadaEm: new Date(), aparelhoHash, minutos: null,
      dispositivo: device(res?.req.headers['user-agent'] ?? ''), ultimaAtividade: new Date(),
      expiraEm: new Date(Date.now() + lifetime), renovacaoHash: digest(secret),
    } });
    if (previous) {
      await this.db.sessaoAcesso.updateMany({
        where: { id: previous.id, usuarioId: user.id, revogadaEm: null }, data: { revogadaEm: new Date() },
      });
      if (res) clearRenewal(res, previous.id);
    }
    const sessao = await sessionInfo(this.db, row.id, user);
    if (res) res.cookie('kaizen-aparelho', deviceKey, { ...options(res), maxAge: lifetime });
    if (res) res.cookie(cookieName(row.id), secret, { ...options(res), maxAge: lifetime });
    return sessao;
  }

  async renew(req: Request, res: Response, verify: JwtStrategy['validate']) {
    // Expiração do JWT só é tolerada aqui, com prova adicional vinculada à sessão.
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) throw new UnauthorizedException();
    let payload: JwtPayload;
    try { payload = this.jwt.verify(token, { ignoreExpiration: true }); }
    catch { throw new UnauthorizedException(); }
    if (!payload.sid || payload.impersonationSessionId) throw new UnauthorizedException();
    const secret = readCookie(req, cookieName(payload.sid));
    if (!secret) throw new UnauthorizedException();
    const user = await verify(payload);
    const next = randomBytes(32).toString('hex');
    const rotated = await this.db.sessaoAcesso.updateMany({
      where: { id: payload.sid, usuarioId: user.id, revogadaEm: null, renovacaoHash: digest(secret), expiraEm: { gt: new Date() } },
      data: { renovacaoHash: digest(next), expiraEm: new Date(Date.now() + lifetime) },
    });
    if (!rotated.count) throw new UnauthorizedException();
    res.cookie(cookieName(payload.sid), next, { ...options(res), maxAge: lifetime });
    return {
      accessToken: this.jwt.sign({ sub: user.id, email: user.email, role: user.role,
        restauranteId: user.restauranteId, sid: payload.sid, credentialVersion: payload.credentialVersion }),
      sessao: user.sessao,
    };
  }

  async touch(user: Actor, id: string) {
    const now = new Date();
    await this.db.sessaoAcesso.updateMany({
      where: { id, usuarioId: user.id, revogadaEm: null, ultimaAtividade: { lt: now } },
      data: { ultimaAtividade: now },
    });
    return sessionInfo(this.db, id, user);
  }

  async save(user: Actor, id: string, scope: unknown, value: unknown) {
    if (value !== null && (typeof value !== 'number' || !Number.isInteger(value) ||
      (value !== 0 && (value < 15 || value > 172800)))) throw new BadRequestException('Escolha entre 15 minutos e 120 dias ou Nunca.');
    {
      const global = scope === 'global' && user.role === 'SUPER_ADMIN';
      if (!global && !(scope === 'restaurante' && user.role === 'ADMIN' && user.restauranteId)) throw new ForbiddenException();
      const chave = global ? 'global' : tenantKey(user.restauranteId);
      if (global && value === null) throw new BadRequestException();
      await this.db.$transaction(async tx => {
        // Aplicar o prazo antigo aos aparelhos fechados antes de afrouxar a política.
        const old = await defaults(tx, global ? null : user.restauranteId);
        const previous = global ? old.global : old.restaurante ?? old.global;
        if (previous > 0) {
          const overrides = global ? await tx.politicaSessao.findMany({
            where: { chave: { startsWith: 'restaurante:' } }, select: { chave: true },
          }) : [];
          const ids = overrides.map(x => Number(x.chave.split(':')[1]));
          const expired = await tx.sessaoAcesso.groupBy({
            by: ['usuarioId'], _max: { ordem: true },
            where: {
              revogadaEm: null,
              ultimaAtividade: { lte: new Date(Date.now() - previous * 60000) },
              ...(global ? { OR: [{ restauranteId: null }, { restauranteId: { notIn: ids } }] } : { restauranteId: user.restauranteId }),
            },
          });
          // O prazo mínimo de inatividade (15 min) já ultrapassou o aviso (1 min).
          // Encerrar também os acessos substituídos mesmo se todas as abas estavam fechadas.
          if (expired.length) await tx.sessaoAcesso.updateMany({
            where: {
              revogadaEm: null,
              OR: expired.map(({ usuarioId, _max }) => ({ usuarioId, ordem: { lte: _max.ordem! } })),
            },
            data: { revogadaEm: new Date() },
          });
        }
        if (value === null) await tx.politicaSessao.deleteMany({ where: { chave } });
        else await tx.politicaSessao.upsert({ where: { chave }, create: { chave, minutos: value }, update: { minutos: value } });
        await tx.appLog.create({ data: { acao: 'POLITICA_SESSAO_ALTERADA', entidade: 'PoliticaSessao',
          usuarioId: user.id, restauranteId: global ? null : user.restauranteId,
          detalhes: { escopo: scope as string, anterior: global ? old.global : old.restaurante, minutos: value } } });
      }, { isolationLevel: 'Serializable' });
    }
    return this.touch(user, id);
  }

  async devices(user: Actor) {
    const rules = await defaults(this.db, user.restauranteId);
    const rows = await this.db.sessaoAcesso.findMany({
      where: { usuarioId: user.id, restauranteId: user.restauranteId, revogadaEm: null, expiraEm: { gt: new Date() } },
      orderBy: { ultimaAtividade: 'desc' },
    });
    return rows.filter(r => isValid(r, user, policy(r.minutos, rules.restaurante, rules.global).minutos, Date.now()))
      .map(({ id, dispositivo, ultimaAtividade }) => ({ id, dispositivo, ultimaAtividade }));
  }

  async revoke(id: string, usuarioId: number) {
    await this.db.$transaction(async tx => {
      const current = await tx.sessaoAcesso.findFirst({ where: { id, usuarioId, revogadaEm: null } });
      if (!current) throw new ForbiddenException();
      const now = new Date();
      // Ao sair depois do prazo, nunca restaurar uma sessão substituída.
      const where = +now >= +current.criadaEm + 60000 ? { ordem: { lte: current.ordem } } : { id };
      await tx.sessaoAcesso.updateMany({ where: { ...where, usuarioId, revogadaEm: null }, data: { revogadaEm: now } });
    });
  }
}
