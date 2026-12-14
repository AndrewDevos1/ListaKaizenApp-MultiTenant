import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TipoNotificacao, UserRole } from '@prisma/client';
import { PushService } from '../push/push.service';

const TITULOS_NOTIFICACAO: Record<string, string> = {
  SUBMISSAO_PENDENTE: 'Nova submissão', SUBMISSAO_APROVADA: 'Submissão aprovada', SUBMISSAO_REJEITADA: 'Submissão rejeitada', RECEBIMENTO_CONFIRMADO: 'Recebimento confirmado', LISTA_RAPIDA_PENDENTE: 'Lista rápida pendente', LISTA_RAPIDA_APROVADA: 'Lista rápida aprovada', LISTA_RAPIDA_REJEITADA: 'Lista rápida rejeitada', SUGESTAO_APROVADA: 'Sugestão aprovada', SUGESTAO_REJEITADA: 'Sugestão rejeitada',
};
type Cursor = { criadoEm: string; id: number };

@Injectable()
export class NotificacoesService {
  constructor(private prisma: PrismaService, private push: PushService) {}

  async criarNaTransacao(tx: any, input: { usuarioId: number; restauranteId: number; tipo: TipoNotificacao; mensagem: string; referenciaId?: number; deepLink?: string }) {
    return tx.notificacao.create({ data: { ...input, lida: false } });
  }

  async notificarSubmissaoPendenteNaTransacao(tx: any, restauranteId: number, submissaoId: number) {
    const admins = await tx.usuario.findMany({ where: { restauranteId, role: { in: [UserRole.ADMIN, UserRole.SUPER_ADMIN] }, ativo: true, aprovado: true }, select: { id: true } });
    if (!admins.length) return [];
    const criadas = await tx.notificacao.createManyAndReturn({ data: admins.map(({ id }: { id: number }) => ({ usuarioId: id, restauranteId, tipo: TipoNotificacao.SUBMISSAO_PENDENTE, mensagem: `Nova submissão #${submissaoId} pendente de aprovação.`, referenciaId: submissaoId, deepLink: `/admin/submissoes/${submissaoId}`, lida: false })), skipDuplicates: true, select: { usuarioId: true } });
    return criadas.map(({ usuarioId }: { usuarioId: number }) => ({ usuarioId, submissaoId }));
  }

  async dispararSubmissaoPendente(destinatarios: { usuarioId: number; submissaoId: number }[]) {
    await Promise.all(destinatarios.map(({ usuarioId, submissaoId }) => this.push.sendToUser(usuarioId, { title: 'Nova submissão', body: `Nova submissão #${submissaoId} pendente de aprovação.`, url: `/admin/submissoes/${submissaoId}` }).catch(() => undefined)));
  }

  async criar(usuarioId: number, restauranteId: number, tipo: TipoNotificacao, mensagem: string) {
    const notificacao = await this.prisma.notificacao.create({ data: { usuarioId, restauranteId, tipo, mensagem, lida: false } });
    this.push.sendToUser(usuarioId, { title: TITULOS_NOTIFICACAO[tipo] ?? 'Gestão Kaizen', body: mensagem, url: '/admin/dashboard' }).catch(() => undefined);
    return notificacao;
  }

  async findAll(usuarioId: number, restauranteId: number, cursor?: string, limit = 20) {
    const where = await this.buildWhereUsuario(usuarioId, restauranteId);
    const decoded = this.decodeCursor(cursor);
    const pageWhere = decoded ? { ...where, OR: [{ criadoEm: { lt: new Date(decoded.criadoEm) } }, { criadoEm: new Date(decoded.criadoEm), id: { lt: decoded.id } }] } : where;
    const rows = await this.prisma.notificacao.findMany({ where: pageWhere, orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }], take: limit + 1 });
    const data = rows.slice(0, limit);
    const last = data.at(-1);
    return { data, nextCursor: rows.length > limit && last ? this.encodeCursor(last) : null };
  }

  async contarNaoLidas(usuarioId: number, restauranteId: number) { return { count: await this.prisma.notificacao.count({ where: { ...(await this.buildWhereUsuario(usuarioId, restauranteId)), lida: false } }) }; }

  async marcarLida(id: number, usuarioId: number, restauranteId: number) {
    const notificacao = await this.prisma.notificacao.findFirst({ where: { id, ...(await this.buildWhereUsuario(usuarioId, restauranteId)) } });
    if (!notificacao) throw new NotFoundException('Notificação não encontrada');
    return this.prisma.notificacao.update({ where: { id }, data: { lida: true } });
  }

  async marcarTodasLidas(usuarioId: number, restauranteId: number) { await this.prisma.notificacao.updateMany({ where: { ...(await this.buildWhereUsuario(usuarioId, restauranteId)), lida: false }, data: { lida: true } }); return { message: 'Todas as notificações foram marcadas como lidas' }; }
  async limparTodas(usuarioId: number, restauranteId: number) { const result = await this.prisma.notificacao.deleteMany({ where: await this.buildWhereUsuario(usuarioId, restauranteId) }); return { message: 'Notificações limpas com sucesso', removidas: result.count }; }

  private async buildWhereUsuario(usuarioId: number, restauranteId: number) {
    const admin = await this.prisma.usuario.findFirst({ where: { id: usuarioId, OR: [{ role: UserRole.SUPER_ADMIN }, { role: UserRole.ADMIN, restauranteId }], ativo: true, aprovado: true }, select: { id: true } });
    return admin ? { usuarioId, restauranteId } : { usuarioId, restauranteId, NOT: { tipo: TipoNotificacao.SUBMISSAO_PENDENTE } };
  }
  private encodeCursor(row: { criadoEm: Date; id: number }) { return Buffer.from(JSON.stringify({ criadoEm: row.criadoEm.toISOString(), id: row.id })).toString('base64url'); }
  private decodeCursor(cursor?: string): Cursor | undefined {
    if (!cursor) return undefined;
    try {
      if (!/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error();
      const value = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as Cursor;
      const criadoEm = new Date(value.criadoEm);
      if (!Number.isInteger(value.id) || value.id < 1 || typeof value.criadoEm !== 'string' || Number.isNaN(criadoEm.valueOf()) || criadoEm.toISOString() !== value.criadoEm) throw new Error();
      return value;
    } catch {
      throw new BadRequestException('Cursor inválido');
    }
  }
}
