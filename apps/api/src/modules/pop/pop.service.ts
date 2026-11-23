import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { StatusPOPExecucao } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreatePOPTemplateDto } from './dto/create-pop-template.dto';
import { UpdatePOPTemplateDto } from './dto/update-pop-template.dto';
import { AddPassoDto } from './dto/add-passo.dto';
import { IniciarExecucaoDto } from './dto/iniciar-execucao.dto';
import { MarcarPassoDto } from './dto/marcar-passo.dto';
import { UpdatePOPListaExecucaoItemDto } from './dto/update-pop-list-execution-item.dto';
import { AlterarColaboradorPOPListaDto, CreatePOPCategoriaDto, CreatePOPListaDto, ReorderPOPListaDto, UpdatePOPListaDto } from './dto/pop-list.dto';


@Injectable()
export class POPService {
  constructor(private prisma: PrismaService) {}

  // ─── Helpers ──────────────────────────────────────────────────────────────

  private async findTemplateOrFail(id: number, restauranteId: number) {
    const template = await this.prisma.pOPTemplate.findFirst({
      where: { id, restauranteId },
    });
    if (!template) {
      throw new NotFoundException('Template POP não encontrado');
    }
    return template;
  }

  private async findExecucaoOrFail(id: number, restauranteId: number) {
    const execucao = await this.prisma.pOPExecucao.findFirst({
      where: { id, restauranteId },
    });
    if (!execucao) {
      throw new NotFoundException('Execução POP não encontrada');
    }
    return execucao;
  }

  // ─── Templates — Admin ────────────────────────────────────────────────────

  async createTemplate(restauranteId: number, dto: CreatePOPTemplateDto) {
    return this.prisma.$transaction(async (tx) => {
      return tx.pOPTemplate.create({
        data: {
          restauranteId,
          nome: dto.nome,
          tipo: dto.tipo,
          descricao: dto.descricao,
          passos: {
            create: dto.passos.map((passo) => ({
              descricao: passo.descricao,
              ordem: passo.ordem,
            })),
          },
        },
        include: {
          passos: { orderBy: { ordem: 'asc' } },
        },
      });
    });
  }

  async findAllTemplates(restauranteId: number) {
    return this.prisma.pOPTemplate.findMany({
      where: { restauranteId, ativo: true },
      include: {
        passos: { orderBy: { ordem: 'asc' } },
        _count: { select: { execucoes: true } },
      },
      orderBy: { criadoEm: 'desc' },
    });
  }

  async findOneTemplate(id: number, restauranteId: number) {
    const template = await this.prisma.pOPTemplate.findFirst({
      where: { id, restauranteId },
      include: {
        passos: { orderBy: { ordem: 'asc' } },
        _count: { select: { execucoes: true } },
      },
    });
    if (!template) {
      throw new NotFoundException('Template POP não encontrado');
    }
    return template;
  }

  async updateTemplate(
    id: number,
    restauranteId: number,
    dto: UpdatePOPTemplateDto,
  ) {
    await this.findTemplateOrFail(id, restauranteId);

    return this.prisma.pOPTemplate.update({
      where: { id },
      data: {
        ...(dto.nome !== undefined ? { nome: dto.nome } : {}),
        ...(dto.tipo !== undefined ? { tipo: dto.tipo } : {}),
        ...(dto.descricao !== undefined ? { descricao: dto.descricao } : {}),
      },
      include: {
        passos: { orderBy: { ordem: 'asc' } },
      },
    });
  }

  async addPasso(templateId: number, restauranteId: number, dto: AddPassoDto) {
    await this.findTemplateOrFail(templateId, restauranteId);

    return this.prisma.pOPPasso.create({
      data: {
        templateId,
        descricao: dto.descricao,
        ordem: dto.ordem,
      },
    });
  }

  async deletePasso(passoId: number, restauranteId: number) {
    const passo = await this.prisma.pOPPasso.findFirst({
      where: {
        id: passoId,
        template: { restauranteId },
      },
    });
    if (!passo) {
      throw new NotFoundException('Passo não encontrado');
    }

    return this.prisma.pOPPasso.delete({
      where: { id: passoId },
    });
  }

  // ─── Execuções — Admin ────────────────────────────────────────────────────

  async findAllExecucoesAdmin(restauranteId: number) {
    return this.prisma.pOPExecucao.findMany({
      where: { restauranteId },
      include: {
        template: { select: { id: true, nome: true, tipo: true } },
        usuario: { select: { id: true, nome: true, email: true } },
        _count: { select: { itens: true } },
      },
      orderBy: { criadoEm: 'desc' },
    });
  }

  // ─── Execuções — Colaborador ──────────────────────────────────────────────

  async iniciarExecucao(
    usuarioId: number,
    restauranteId: number,
    dto: IniciarExecucaoDto,
  ) {
    // Verifica que o template existe e pertence ao restaurante
    const template = await this.prisma.pOPTemplate.findFirst({
      where: { id: dto.templateId, restauranteId, ativo: true },
      include: { passos: true },
    });
    if (!template) {
      throw new NotFoundException('Template POP não encontrado ou inativo');
    }

    return this.prisma.$transaction(async (tx) => {
      const execucao = await tx.pOPExecucao.create({
        data: {
          templateId: dto.templateId,
          usuarioId,
          restauranteId,
          status: StatusPOPExecucao.EM_ANDAMENTO,
          itens: {
            create: template.passos.map((passo) => ({
              passoId: passo.id,
              marcado: false,
            })),
          },
        },
        include: {
          template: { select: { id: true, nome: true, tipo: true } },
          itens: {
            include: { passo: true },
            orderBy: { passo: { ordem: 'asc' } },
          },
        },
      });

      return execucao;
    });
  }

  async findAllExecucoesColaborador(usuarioId: number, restauranteId: number) {
    return this.prisma.pOPExecucao.findMany({
      where: { usuarioId, restauranteId },
      include: {
        template: { select: { id: true, nome: true, tipo: true } },
        _count: { select: { itens: true } },
      },
      orderBy: { criadoEm: 'desc' },
    });
  }

  async findOneExecucao(id: number, restauranteId: number, usuarioId?: number, role?: string) {
    const execucao = await this.prisma.pOPExecucao.findFirst({
      where: { id, restauranteId },
      include: {
        template: { select: { id: true, nome: true, tipo: true } },
        usuario: { select: { id: true, nome: true, email: true } },
        itens: {
          include: { passo: true },
          orderBy: { passo: { ordem: 'asc' } },
        },
      },
    });
    if (!execucao) {
      throw new NotFoundException('Execução POP não encontrada');
    }
    if (role === 'COLLABORATOR' && execucao.usuarioId !== usuarioId) {
      throw new ForbiddenException('Você não é o dono desta execução');
    }
    return execucao;
  }

  async marcarPasso(
    execucaoId: number,
    passoId: number,
    restauranteId: number,
    usuarioId: number,
    role: string,
    dto: MarcarPassoDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const [execucao] = await tx.$queryRaw<Array<{ usuarioId: number; status: StatusPOPExecucao }>>`
        SELECT "usuario_id" AS "usuarioId", "status"
        FROM "pop_execucoes"
        WHERE "id" = ${execucaoId} AND "restaurante_id" = ${restauranteId}
        FOR UPDATE
      `;
      if (!execucao) {
        throw new NotFoundException('Execução POP não encontrada');
      }
      // The collaborator route retains admin read access; writes remain owner-only.
      if (role !== 'COLLABORATOR' || execucao.usuarioId !== usuarioId) {
        throw new ForbiddenException('Você não é o dono desta execução');
      }
      if (execucao.status !== StatusPOPExecucao.EM_ANDAMENTO) {
        throw new BadRequestException(
          'Só é possível marcar passos em execuções EM_ANDAMENTO',
        );
      }
      return tx.pOPExecucaoItem.update({
        where: { execucaoId_passoId: { execucaoId, passoId } },
        data: { marcado: dto.marcado, observacao: dto.observacao },
        include: { passo: true },
      });
    });
  }

  async concluirExecucao(
    id: number,
    usuarioId: number,
    restauranteId: number,
  ) {
    const execucao = await this.findExecucaoOrFail(id, restauranteId);

    if (execucao.usuarioId !== usuarioId) {
      throw new ForbiddenException('Você não é o dono desta execução');
    }

    if (execucao.status !== StatusPOPExecucao.EM_ANDAMENTO) {
      throw new BadRequestException(
        'Apenas execuções EM_ANDAMENTO podem ser concluídas',
      );
    }

    return this.prisma.pOPExecucao.update({
      where: { id },
      data: { status: StatusPOPExecucao.CONCLUIDO },
      include: {
        template: { select: { id: true, nome: true, tipo: true } },
        itens: {
          include: { passo: true },
          orderBy: { passo: { ordem: 'asc' } },
        },
      },
    });
  }

  private adminListInclude = { categoria: true, tarefas: { include: { template: { select: { id: true, nome: true, tipo: true } } }, orderBy: { ordem: 'asc' as const } }, colaboradores: { include: { usuario: { select: { id: true, nome: true } } } } };
  private collaboratorListInclude = { categoria: true, tarefas: { include: { template: { select: { id: true, nome: true, tipo: true } } }, orderBy: { ordem: 'asc' as const } } };
  async createCategoria(restauranteId: number, dto: CreatePOPCategoriaDto) { return this.prisma.pOPCategoria.create({ data: { restauranteId, nome: dto.nome.trim() } }); }
  async listCategorias(restauranteId: number) { return this.prisma.pOPCategoria.findMany({ where: { restauranteId }, orderBy: { nome: 'asc' } }); }
  private async lockList(tx: any, id: number, restauranteId: number, deleted = false) { await tx.$executeRaw`SELECT pg_advisory_xact_lock(${id}::int, 0::int)`; const list = await tx.pOPLista.findFirst({ where: { id, restauranteId, deletado: deleted }, include: this.adminListInclude }); if (!list) throw new NotFoundException('Lista POP não encontrada'); return list; }
  private async validateTemplates(tx: any, restauranteId: number, ids: number[], categoriaId?: number) { if (new Set(ids).size !== ids.length) throw new BadRequestException('Templates repetidos'); if (await tx.pOPTemplate.count({ where: { id: { in: ids }, restauranteId, ativo: true } }) !== ids.length) throw new BadRequestException('Template inválido'); if (categoriaId !== undefined && !await tx.pOPCategoria.findFirst({ where: { id: categoriaId, restauranteId } })) throw new BadRequestException('Categoria inválida'); }
  private async validateCollaborators(tx: any, restauranteId: number, ids: number[]) { if (ids.length && await tx.usuario.count({ where: { id: { in: ids }, restauranteId, role: 'COLLABORATOR' } }) !== ids.length) throw new BadRequestException('Colaborador inválido'); }
  async createLista(restauranteId: number, dto: CreatePOPListaDto) { const ids = [...new Set(dto.colaboradorIds || [])]; return this.prisma.$transaction(async tx => { await this.validateTemplates(tx, restauranteId, dto.templateIds, dto.categoriaId); await this.validateCollaborators(tx, restauranteId, ids); return tx.pOPLista.create({ data: { restauranteId, nome: dto.nome.trim(), descricao: dto.descricao?.trim(), recorrencia: dto.recorrencia, publico: dto.publico, categoriaId: dto.categoriaId, tarefas: { create: dto.templateIds.map((templateId, ordem) => ({ templateId, ordem })) }, colaboradores: { create: ids.map(usuarioId => ({ usuarioId })) }, historico: { create: { restauranteId, acao: 'CRIADA' } } }, include: this.adminListInclude }); }); }
  async listListas(restauranteId: number) { return this.prisma.pOPLista.findMany({ where: { restauranteId, deletado: false }, include: this.adminListInclude, orderBy: [{ categoriaId: 'asc' }, { nome: 'asc' }] }); }
  async listListasColaborador(restauranteId: number, userId: number) { return this.prisma.pOPLista.findMany({ where: { restauranteId, deletado: false, OR: [{ publico: true }, { colaboradores: { some: { usuarioId: userId } } }] }, include: this.collaboratorListInclude, orderBy: [{ categoriaId: 'asc' }, { nome: 'asc' }] }); }
  async listListasExcluidas(restauranteId: number) { return this.prisma.pOPLista.findMany({ where: { restauranteId, deletado: true }, include: this.adminListInclude, orderBy: { atualizadoEm: 'desc' } }); }
  async getLista(id: number, restauranteId: number) { const list = await this.prisma.pOPLista.findFirst({ where: { id, restauranteId, deletado: false }, include: this.adminListInclude }); if (!list) throw new NotFoundException('Lista POP não encontrada'); return list; }
  async getListaColaborador(id: number, restauranteId: number, userId: number) { const list = await this.prisma.pOPLista.findFirst({ where: { id, restauranteId, deletado: false, OR: [{ publico: true }, { colaboradores: { some: { usuarioId: userId } } }] }, include: this.collaboratorListInclude }); if (!list) throw new ForbiddenException('Lista POP não atribuída'); return list; }
  async updateLista(id: number, restauranteId: number, dto: UpdatePOPListaDto) { return this.prisma.$transaction(async tx => { await this.lockList(tx, id, restauranteId); if (dto.categoriaId !== undefined && dto.categoriaId !== null && !await tx.pOPCategoria.findFirst({ where: { id: dto.categoriaId, restauranteId } })) throw new BadRequestException('Categoria inválida'); await tx.pOPLista.update({ where: { id }, data: { ...dto, ...(dto.nome !== undefined ? { nome: dto.nome.trim() } : {}), ...(dto.descricao !== undefined ? { descricao: dto.descricao === null ? null : dto.descricao.trim() } : {}) } }); await tx.pOPListaHistorico.create({ data: { listaId: id, restauranteId, acao: 'EDITADA' } }); return tx.pOPLista.findUniqueOrThrow({ where: { id }, include: this.adminListInclude }); }); }
  async reorderLista(id: number, restauranteId: number, dto: ReorderPOPListaDto) { return this.prisma.$transaction(async tx => { const list = await this.lockList(tx, id, restauranteId); const current = list.tarefas.map((t: any) => t.templateId); if (dto.templateIds.length !== current.length || new Set(dto.templateIds).size !== current.length || dto.templateIds.some(t => !current.includes(t))) throw new BadRequestException('Ordem inválida'); await Promise.all(dto.templateIds.map((templateId, ordem) => tx.pOPListaTarefa.update({ where: { listaId_templateId: { listaId: id, templateId } }, data: { ordem } }))); await tx.pOPListaHistorico.create({ data: { listaId: id, restauranteId, acao: 'REORDENADA', detalhes: dto.templateIds } }); return tx.pOPLista.findUniqueOrThrow({ where: { id }, include: this.adminListInclude }); }); }
  async addColaborador(id: number, restauranteId: number, dto: AlterarColaboradorPOPListaDto) { return this.prisma.$transaction(async tx => { await this.lockList(tx, id, restauranteId); await this.validateCollaborators(tx, restauranteId, [dto.usuarioId]); await tx.pOPListaColaborador.upsert({ where: { listaId_usuarioId: { listaId: id, usuarioId: dto.usuarioId } }, create: { listaId: id, usuarioId: dto.usuarioId }, update: {} }); await tx.pOPListaHistorico.create({ data: { listaId: id, restauranteId, acao: 'ATRIBUIDA', detalhes: { usuarioId: dto.usuarioId } } }); return tx.pOPLista.findUniqueOrThrow({ where: { id }, include: this.adminListInclude }); }); }
  async removeColaborador(id: number, restauranteId: number, dto: AlterarColaboradorPOPListaDto) { return this.prisma.$transaction(async tx => { await this.lockList(tx, id, restauranteId); const result = await tx.pOPListaColaborador.deleteMany({ where: { listaId: id, usuarioId: dto.usuarioId } }); if (!result.count) throw new NotFoundException('Atribuição não encontrada'); await tx.pOPListaHistorico.create({ data: { listaId: id, restauranteId, acao: 'RETIRADA', detalhes: { usuarioId: dto.usuarioId } } }); return tx.pOPLista.findUniqueOrThrow({ where: { id }, include: this.adminListInclude }); }); }
  async deleteLista(id: number, restauranteId: number) { return this.prisma.$transaction(async tx => { await this.lockList(tx, id, restauranteId); await tx.pOPLista.update({ where: { id }, data: { deletado: true, ativo: false } }); await tx.pOPListaHistorico.create({ data: { listaId: id, restauranteId, acao: 'REMOVIDA' } }); return tx.pOPLista.findUniqueOrThrow({ where: { id }, include: this.adminListInclude }); }); }
  async restoreLista(id: number, restauranteId: number) { return this.prisma.$transaction(async tx => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(${id}::int, 0::int)`; const list = await tx.pOPLista.findFirst({ where: { id, restauranteId }, include: this.adminListInclude }); if (!list) throw new NotFoundException('Lista POP não encontrada'); if (list.deletado) { await tx.pOPLista.update({ where: { id }, data: { deletado: false, ativo: true } }); await tx.pOPListaHistorico.create({ data: { listaId: id, restauranteId, acao: 'RESTAURADA' } }); } return { ...list, deletado: false, ativo: true }; }); }

  async cancelarExecucao(
    id: number,
    usuarioId: number,
    restauranteId: number,
  ) {
    const execucao = await this.findExecucaoOrFail(id, restauranteId);

    if (execucao.usuarioId !== usuarioId) {
      throw new ForbiddenException('Você não é o dono desta execução');
    }

    if (execucao.status !== StatusPOPExecucao.EM_ANDAMENTO) {
      throw new BadRequestException(
        'Apenas execuções EM_ANDAMENTO podem ser canceladas',
      );
    }

    return this.prisma.pOPExecucao.update({
      where: { id },
      data: { status: StatusPOPExecucao.CANCELADO },
      include: {
        template: { select: { id: true, nome: true, tipo: true } },
      },
    });
  }

  async iniciarExecucaoLista(listaId: number, usuarioId: number, restauranteId: number) {
    return this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${listaId}::int, 0::int)`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${listaId}::int, ${usuarioId}::int)`;
      const include = { itens: { include: { historico: true }, orderBy: { ordem: 'asc' as const } } };
      const active = await tx.pOPListaExecucao.findFirst({ where: { listaId, usuarioId, restauranteId, status: StatusPOPExecucao.EM_ANDAMENTO }, include });
      if (active) return active;
      const lista = await tx.pOPLista.findFirst({ where: { id: listaId, restauranteId, deletado: false, ativo: true, OR: [{ publico: true }, { colaboradores: { some: { usuarioId } } }] }, include: { tarefas: { include: { template: { include: { passos: { orderBy: { ordem: 'asc' } } } } }, orderBy: { ordem: 'asc' } } } });
      if (!lista) throw new NotFoundException('Lista POP não encontrada');
      const snapshot = { nome: lista.nome, descricao: lista.descricao, recorrencia: lista.recorrencia };
      return tx.pOPListaExecucao.create({ data: { listaId, usuarioId, restauranteId, snapshot, itens: { create: lista.tarefas.map(t => ({ templateId: t.templateId, obrigatoria: t.obrigatoria, ordem: t.ordem, snapshot: { nome: t.template.nome, descricao: t.template.descricao, tipo: t.template.tipo, passos: t.template.passos.map(p => ({ descricao: p.descricao, ordem: p.ordem })) } })) } }, include });
    });
  }

  private executionInclude = { itens: { include: { historico: { orderBy: { criadoEm: 'asc' as const } } }, orderBy: { ordem: 'asc' as const } }, revisoes: { orderBy: { criadoEm: 'asc' as const } } };
  async findListaExecucao(id: number, usuarioId: number, restauranteId: number) {
    const execution = await this.prisma.pOPListaExecucao.findFirst({ where: { id, usuarioId, restauranteId }, include: this.executionInclude });
    if (!execution) throw new NotFoundException('Execução POP não encontrada');
    return execution;
  }
  async findAllListaExecucoesAdmin(restauranteId: number) { return this.prisma.pOPListaExecucao.findMany({ where: { restauranteId }, include: { _count: { select: { itens: true, revisoes: true } } }, orderBy: { criadoEm: 'desc' } }); }
  async findListaExecucaoAdmin(id: number, restauranteId: number) { const execution = await this.prisma.pOPListaExecucao.findFirst({ where: { id, restauranteId }, include: this.executionInclude }); if (!execution) throw new NotFoundException('Execução POP não encontrada'); return execution; }
  private async adminExecutionTransition(id: number, restauranteId: number, adminId: number, action: 'REVISADA' | 'ARQUIVADA' | 'DESARQUIVADA', observacao?: string) { return this.prisma.$transaction(async tx => { const [execution] = await tx.$queryRaw<Array<{ id: number; arquivada: boolean; status: StatusPOPExecucao }>>`SELECT "id", "arquivada", "status" FROM "pop_lista_execucoes" WHERE "id"=${id} AND "restaurante_id"=${restauranteId} FOR UPDATE`; if (!execution) throw new NotFoundException('Execução POP não encontrada'); if (action === 'ARQUIVADA' && execution.status === StatusPOPExecucao.EM_ANDAMENTO) throw new BadRequestException('Apenas execuções CONCLUIDO ou CANCELADO podem ser arquivadas'); if ((action === 'ARQUIVADA' && !execution.arquivada) || (action === 'DESARQUIVADA' && execution.arquivada)) { await tx.$executeRaw`SELECT set_config('app.pop_archive_transition', 'on', true)`; await tx.pOPListaExecucao.update({ where: { id }, data: action === 'ARQUIVADA' ? { arquivada: true, arquivadaEm: new Date() } : { arquivada: false, arquivadaEm: null } }); } await tx.pOPListaExecucaoHistorico.create({ data: { execucaoId: id, restauranteId, administradorId: adminId, acao: action, observacao } }); return tx.pOPListaExecucao.findUniqueOrThrow({ where: { id }, include: this.executionInclude }); }); }
  async reviewListaExecucao(id: number, restauranteId: number, adminId: number, observacao?: string) { return this.adminExecutionTransition(id, restauranteId, adminId, 'REVISADA', observacao); }
  async archiveListaExecucao(id: number, restauranteId: number, adminId: number) { return this.adminExecutionTransition(id, restauranteId, adminId, 'ARQUIVADA'); }
  async unarchiveListaExecucao(id: number, restauranteId: number, adminId: number) { return this.adminExecutionTransition(id, restauranteId, adminId, 'DESARQUIVADA'); }

  async atualizarItemLista(execucaoId: number, itemId: number, usuarioId: number, restauranteId: number, dto: UpdatePOPListaExecucaoItemDto) {
    return this.prisma.$transaction(async tx => {
      const [execution] = await tx.$queryRaw<Array<{ status: StatusPOPExecucao; arquivada: boolean }>>`SELECT "status", "arquivada" FROM "pop_lista_execucoes" WHERE "id"=${execucaoId} AND "usuario_id"=${usuarioId} AND "restaurante_id"=${restauranteId} FOR UPDATE`;
      if (!execution) throw new NotFoundException('Execução POP não encontrada');
      if (execution.arquivada || execution.status !== StatusPOPExecucao.EM_ANDAMENTO) throw new BadRequestException('Execução arquivada ou concluída é imutável');
      const item = await tx.pOPListaExecucaoItem.findFirst({ where: { id: itemId, execucaoId } });
      if (!item) throw new NotFoundException('Item POP não encontrado');
      const data = { concluido: dto.concluido, ...(dto.medicao !== undefined ? { medicao: dto.medicao } : {}), ...(dto.unidade !== undefined ? { unidade: dto.unidade } : {}), ...(dto.desvio !== undefined ? { desvio: dto.desvio } : {}), ...(dto.acaoCorretiva !== undefined ? { acaoCorretiva: dto.acaoCorretiva } : {}) };
      const updated = await tx.pOPListaExecucaoItem.update({ where: { id: itemId }, data });
      await tx.pOPListaExecucaoItemHistorico.create({ data: { itemId, usuarioId, dados: { antes: { concluido: item.concluido, medicao: item.medicao, unidade: item.unidade, desvio: item.desvio, acaoCorretiva: item.acaoCorretiva }, depois: { concluido: updated.concluido, medicao: updated.medicao, unidade: updated.unidade, desvio: updated.desvio, acaoCorretiva: updated.acaoCorretiva } } } });
      return updated;
    });
  }

  async concluirExecucaoLista(id: number, usuarioId: number, restauranteId: number) {
    return this.prisma.$transaction(async tx => {
      const [execution] = await tx.$queryRaw<Array<{ status: StatusPOPExecucao; arquivada: boolean }>>`SELECT "status", "arquivada" FROM "pop_lista_execucoes" WHERE "id"=${id} AND "usuario_id"=${usuarioId} AND "restaurante_id"=${restauranteId} FOR UPDATE`;
      if (!execution) throw new NotFoundException('Execução POP não encontrada');
      if (execution.arquivada || execution.status !== StatusPOPExecucao.EM_ANDAMENTO) throw new BadRequestException('Apenas execuções EM_ANDAMENTO não arquivadas podem ser concluídas');
      if (await tx.pOPListaExecucaoItem.count({ where: { execucaoId: id, obrigatoria: true, concluido: false } })) throw new BadRequestException('Existem tarefas obrigatórias pendentes');
      return tx.pOPListaExecucao.update({ where: { id }, data: { status: StatusPOPExecucao.CONCLUIDO, concluidoEm: new Date() }, include: { itens: { include: { historico: true }, orderBy: { ordem: 'asc' } } } });
    });
  }

}
