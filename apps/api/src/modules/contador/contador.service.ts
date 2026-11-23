import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ContadorPermissao, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { DocumentosFuncionarioService } from '../prontuarios/documentos-funcionario.service';
import { EspelhoService } from '../ponto/espelho.service';

@Injectable()
export class ContadorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly espelho: EspelhoService,
    private readonly documentosFuncionario: DocumentosFuncionarioService,
  ) {}

  async restaurantes(contadorId: number) {
    return this.prisma.$transaction(async (tx) => {
      const associacoes = await tx.contadorRestaurante.findMany({ where: { contadorId }, select: { restauranteId: true } });
      const restauranteIds = [...new Set(associacoes.map(({ restauranteId }) => restauranteId))].sort((a, b) => a - b);
      for (const restauranteId of restauranteIds) await this.lock(tx, contadorId, restauranteId);
      return tx.contadorRestaurante.findMany({
        where: { contadorId, restauranteId: { in: restauranteIds }, permissoes: { isEmpty: false } },
        select: { restaurante: { select: { id: true, nome: true } }, permissoes: true },
        orderBy: { restaurante: { nome: 'asc' } },
      });
    });
  }

  async funcionarios(contadorId: number, restauranteId: number) {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, contadorId, restauranteId);
      await this.requireAnyPermission(contadorId, restauranteId, tx);
      const rows = await tx.contadorFuncionario.findMany({
        where: { contadorId, restauranteId, funcionario: { restauranteId, role: 'COLLABORATOR', ativo: true } },
        select: { funcionario: { select: { id: true, nome: true } } },
        orderBy: { funcionario: { nome: 'asc' } },
      });
      await this.requireAnyPermission(contadorId, restauranteId, tx);
      return rows.map(({ funcionario }) => funcionario);
    });
  }

  async ponto(contadorId: number, restauranteId: number, funcionarioId: number, inicio?: Date, fim?: Date) {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, contadorId, restauranteId);
      await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.PONTO, tx);
      const registros = await tx.registroPonto.findMany({ where: { usuarioId: funcionarioId, restauranteId, removidoEm: null, ...(inicio || fim ? { dataOperacional: { ...(inicio ? { gte: inicioDoDiaUtc(inicio) } : {}), ...(fim ? { lte: fimDoDiaUtc(fim) } : {}) } } : {}) }, orderBy: [{ registradoEm: 'desc' }, { id: 'desc' }] });
      await tx.appLog.create({ data: { acao: 'CONTADOR_PONTO_CONSULTADO', entidade: 'Usuario', entidadeId: funcionarioId, restauranteId, usuarioId: contadorId, detalhes: { dataInicio: inicio?.toISOString().slice(0, 10), dataFim: fim?.toISOString().slice(0, 10) } } });
      return registros;
    });
  }

  async espelhoMensal(contadorId: number, restauranteId: number, funcionarioId: number, competencia: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, contadorId, restauranteId);
      await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.PONTO, tx);
      const espelho = await this.espelho.consultar(restauranteId, funcionarioId, competencia);
      await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.PONTO, tx);
      await tx.appLog.create({ data: { acao: 'CONTADOR_ESPELHO_CONSULTADO', entidade: 'Usuario', entidadeId: funcionarioId, restauranteId, usuarioId: contadorId, detalhes: { competencia } } });
      return espelho;
    });
  }

  async documentos(contadorId: number, restauranteId: number, funcionarioId: number) {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, contadorId, restauranteId);
      await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.DOCUMENTOS, tx);
      const documentos = await this.documentosFuncionario.listar(restauranteId, funcionarioId, tx);
      await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.DOCUMENTOS, tx);
      await tx.appLog.create({ data: { acao: 'CONTADOR_DOCUMENTOS_CONSULTADOS', entidade: 'Usuario', entidadeId: funcionarioId, restauranteId, usuarioId: contadorId } });
      return documentos;
    });
  }

  async obterDocumento(contadorId: number, restauranteId: number, funcionarioId: number, documentoId: number) {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, contadorId, restauranteId);
      await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.DOCUMENTOS, tx);
      const documento = await this.documentosFuncionario.obter(restauranteId, funcionarioId, documentoId, contadorId, tx);
      await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.DOCUMENTOS, tx);
      await tx.appLog.create({ data: { acao: 'CONTADOR_DOCUMENTO_BAIXADO', entidade: 'DocumentoFuncionario', entidadeId: documentoId, restauranteId, usuarioId: contadorId, detalhes: { funcionarioId } } });
      return documento;
    });
  }

  async configurarVinculo(adminId: number, restauranteId: number, contadorId: number, funcionarioId: number, permissoes: ContadorPermissao[]) {
    const permissions = [...new Set(permissoes)];
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lock(tx, contadorId, restauranteId);
      const admin = await tx.usuario.findFirst({ where: { id: adminId, role: { in: ['ADMIN', 'SUPER_ADMIN'] }, OR: [{ role: 'SUPER_ADMIN' }, { role: 'ADMIN', restauranteId }] }, select: { id: true } });
      if (!admin) throw new ForbiddenException('Administrador fora do restaurante');
      const contador = await tx.usuario.findFirst({ where: { id: contadorId, role: 'CONTADOR', ativo: true }, select: { id: true } });
      if (!contador) throw new NotFoundException('Usuário não encontrado no escopo permitido');
      if (permissions.length && !await tx.usuario.findFirst({ where: { id: funcionarioId, restauranteId, role: 'COLLABORATOR', ativo: true }, select: { id: true } })) throw new NotFoundException('Usuário não encontrado no escopo permitido');
      await tx.contadorRestaurante.upsert({ where: { contadorId_restauranteId: { contadorId, restauranteId } }, create: { contadorId, restauranteId, permissoes: permissions }, update: { permissoes: permissions } });
      if (!permissions.length) {
        await tx.contadorFuncionario.deleteMany({ where: { contadorId, restauranteId } });
        await tx.appLog.create({ data: { acao: 'CONTADOR_ACESSO_REVOGADO', entidade: 'ContadorRestaurante', restauranteId, usuarioId: adminId, detalhes: { contadorId, funcionarioId, permissoes: permissions, revoked: true } } });
        return { contadorId, restauranteId, permissoes: permissions };
      }
      const vinculo = await tx.contadorFuncionario.upsert({ where: { contadorId_restauranteId_funcionarioId: { contadorId, restauranteId, funcionarioId } }, create: { contadorId, restauranteId, funcionarioId }, update: {} });
      await tx.appLog.create({ data: { acao: 'CONTADOR_VINCULO_CONFIGURADO', entidade: 'ContadorFuncionario', entidadeId: vinculo.id, restauranteId, usuarioId: adminId, detalhes: { contadorId, funcionarioId, permissoes: permissions } } });
      return vinculo;
    });
  }

  private async requireFuncionario(contadorId: number, restauranteId: number, funcionarioId: number, permissao: ContadorPermissao, prisma: PrismaService | Prisma.TransactionClient = this.prisma) {
    const vinculo = await prisma.contadorFuncionario.findFirst({ where: { contadorId, restauranteId, funcionarioId, funcionario: { restauranteId, role: 'COLLABORATOR', ativo: true }, contador: { contadoresRestaurantes: { some: { restauranteId, permissoes: { has: permissao } } } } }, select: { id: true } });
    if (!vinculo) throw new ForbiddenException('Funcionário não autorizado para este contador');
  }

  private async lock(tx: Prisma.TransactionClient, contadorId: number, restauranteId: number) { await tx.$executeRaw`SELECT pg_advisory_xact_lock(${contadorId}::int, ${restauranteId}::int)`; }

  private async requireAnyPermission(contadorId: number, restauranteId: number, prisma: PrismaService | Prisma.TransactionClient = this.prisma) {
    const acesso = await prisma.contadorRestaurante.findFirst({ where: { contadorId, restauranteId, permissoes: { isEmpty: false } }, select: { id: true } });
    if (!acesso) throw new ForbiddenException('Contador sem permissão neste restaurante');
  }
}

function inicioDoDiaUtc(data: Date) { return new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), data.getUTCDate())); }
function fimDoDiaUtc(data: Date) { return new Date(inicioDoDiaUtc(data).valueOf() + 86_400_000 - 1); }
