import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export type SalvarJornadaExcecao = { usuarioId: number; data: string; trabalha: boolean; entradaPrevista?: string; saidaPrevista?: string; chaveIdempotencia: string };

@Injectable()
export class JornadaExcecoesService {
  constructor(private readonly prisma: PrismaService) {}

  async salvar(restauranteId: number, adminId: number, dto: SalvarJornadaExcecao) {
    const data = dataValida(dto.data);
    if (!dto.chaveIdempotencia?.trim() || dto.chaveIdempotencia.length > 120) throw new BadRequestException('Chave de idempotência inválida');
    if (dto.trabalha && (!hora(dto.entradaPrevista) || !hora(dto.saidaPrevista) || dto.entradaPrevista === dto.saidaPrevista)) throw new BadRequestException('Horários da exceção inválidos');
    return this.prisma.$transaction(async (tx) => {
      const usuario = await tx.usuario.findFirst({ where: { id: dto.usuarioId, restauranteId, role: { in: ['ADMIN', 'COLLABORATOR'] } }, select: { id: true } });
      if (!usuario) throw new NotFoundException('Usuário não encontrado para este restaurante');
      const excecao = await tx.jornadaExcecao.upsert({
        where: { restauranteId_usuarioId_chaveIdempotencia: { restauranteId, usuarioId: usuario.id, chaveIdempotencia: dto.chaveIdempotencia } },
        create: { restauranteId, usuarioId: usuario.id, data, trabalha: dto.trabalha, entradaPrevista: dto.trabalha ? dto.entradaPrevista : null, saidaPrevista: dto.trabalha ? dto.saidaPrevista : null, chaveIdempotencia: dto.chaveIdempotencia, criadoPorId: adminId },
        update: {},
      });
      await tx.appLog.create({ data: { restauranteId, usuarioId: adminId, acao: 'SALVAR_EXCECAO_JORNADA', entidade: 'JornadaExcecao', entidadeId: excecao.id, detalhes: { usuarioId: usuario.id, data: dto.data, trabalha: dto.trabalha } } });
      return excecao;
    });
  }

  async cancelar(restauranteId: number, adminId: number, id: number) {
    const existente = await this.prisma.jornadaExcecao.findUnique({ where: { id } });
    if (!existente || existente.restauranteId !== restauranteId || existente.canceladaEm) throw new NotFoundException('Exceção não encontrada');
    const excecao = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.jornadaExcecao.update({ where: { id }, data: { canceladaEm: new Date(), canceladaPorId: adminId } });
      await tx.appLog.create({ data: { restauranteId, usuarioId: adminId, acao: 'CANCELAR_EXCECAO_JORNADA', entidade: 'JornadaExcecao', entidadeId: id, detalhes: { usuarioId: existente.usuarioId, data: existente.data.toISOString().slice(0, 10) } } });
      return updated;
    });
    return { ...excecao, restaurada: true, explicacao: 'A jornada aplicável à data voltará a valer.' };
  }
}
function hora(value?: string) { return !!value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }
function dataValida(value: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Data inválida'); const data = new Date(`${value}T00:00:00.000Z`); if (data.toISOString().slice(0, 10) !== value) throw new BadRequestException('Data inválida'); return data; }
