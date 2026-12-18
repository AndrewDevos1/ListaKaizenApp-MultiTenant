import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

type AtorEpi = { id: number; role: string; restauranteId?: number | null; impersonating?: boolean };
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { CriarEntregaEpiDto, RecusarEntregaEpiDto } from './dto/criar-entrega-epi.dto';

@Injectable()
export class EntregasEpiService {
  private hash(value: unknown) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
  private normalized(value?: string) { return value?.trim().replace(/\s+/g, ' ') || ''; }
  constructor(private readonly prisma: PrismaService, private readonly notificacoes: NotificacoesService) {}

  async criar(restauranteId: number, criador: { id: number; role: string }, dto: CriarEntregaEpiDto) {
    if (!['ADMIN', 'SUPER_ADMIN'].includes(criador.role)) throw new ForbiddenException();
    if (!dto.itens?.length) throw new BadRequestException('Informe ao menos um item');
    const hashCriacao = this.hash({ funcionarioId: dto.funcionarioId, observacoes: this.normalized(dto.observacoes), itens: dto.itens.map((item) => ({ posicaoId: item.posicaoId, quantidade: String(item.quantidade) })).sort((a, b) => a.posicaoId - b.posicaoId || a.quantidade.localeCompare(b.quantidade)) });
    const existente = await this.prisma.entregaEpi.findFirst({ where: { restauranteId, chaveIdempotencia: dto.chaveIdempotencia }, include: { itens: true } });
    if (existente) {
      if (existente.hashCriacao === hashCriacao) return existente;
      throw new ConflictException('Chave de idempotência já usada com payload diferente');
    }
    try { return await this.prisma.$transaction(async (tx) => {
      const destinatario = await tx.usuario.findFirst({ where: { id: dto.funcionarioId, restauranteId, role: 'COLLABORATOR', ativo: true } });
      if (!destinatario) throw new NotFoundException('Destinatário não encontrado');
      const itens: any[] = [];
      for (const item of dto.itens) {
        const posicao = await tx.posicaoMaterialAlmoxarifado.findFirst({ where: { id: item.posicaoId, restauranteId, ativo: true }, include: { material: true, variante: true } });
        if (!posicao) throw new NotFoundException('Posição não encontrada');
        if (posicao.material.categoria !== 'EPI') throw new BadRequestException('Posição não é material EPI');
        const valorReferencia = posicao.material.valorReferencia;
        if (valorReferencia === null || new Prisma.Decimal(valorReferencia).lessThanOrEqualTo(0)) throw new BadRequestException('Material EPI exige valor de referência positivo');
        itens.push({ posicaoId: posicao.id, materialId: posicao.materialId, varianteId: posicao.varianteId, quantidade: item.quantidade, materialNomeSnapshot: posicao.material.nome, categoriaSnapshot: posicao.material.categoria, valorReferenciaSnapshot: valorReferencia, condicaoSnapshot: 'Conforme entregue', retornavelSnapshot: posicao.material.retornavel, varianteSnapshot: posicao.variante ? JSON.stringify(posicao.variante) : null });
      }
      const entrega = await tx.entregaEpi.create({ data: { restauranteId, funcionarioId: dto.funcionarioId, criadoPorId: criador.id, chaveIdempotencia: dto.chaveIdempotencia, hashCriacao, observacoes: this.normalized(dto.observacoes) || null, itens: { create: itens } } });
      await tx.entregaEpiEvento.create({ data: { restauranteId, entregaId: entrega.id, tipo: 'CRIADA', atorId: criador.id, metadados: { chave: dto.chaveIdempotencia } } });
      await this.notificacoes.criarNaTransacao(tx, { usuarioId: dto.funcionarioId, restauranteId, tipo: 'ENTREGA_EPI', mensagem: 'Nova entrega de EPI disponível', referenciaId: entrega.id, deepLink: `/collaborator/entregas-epi/${entrega.id}` });
      return entrega;
    }); } catch (error) {
      if ((error as any)?.code !== 'P2002') throw error;
      const concorrente = await this.prisma.entregaEpi.findFirst({ where: { restauranteId, chaveIdempotencia: dto.chaveIdempotencia }, include: { itens: true } });
      if (concorrente?.hashCriacao === hashCriacao) return concorrente;
      throw new ConflictException('Chave de idempotência já usada com payload diferente');
    }
  }

  // ponytail: somente GET por destinatário explícito; documentos e mutações ficam fechados.
  private async autorizarLeituraDelegada(tx: Prisma.TransactionClient, restauranteId: number, ator: AtorEpi, funcionarioId: number) {
    if (ator.role !== 'COLLABORATOR' || ator.restauranteId !== restauranteId || ator.impersonating ||
      !Number.isSafeInteger(restauranteId) || restauranteId < 1 || !Number.isSafeInteger(ator.id) ||
      !Number.isSafeInteger(funcionarioId) || funcionarioId < 1 || funcionarioId === ator.id) throw new ForbiddenException();
    const modulos = await tx.$queryRaw<{ modulo_almoxarifado_epi: boolean; ativo: boolean }[]>(Prisma.sql`SELECT modulo_almoxarifado_epi, ativo FROM restaurantes WHERE id = ${restauranteId} FOR SHARE`);
    if (!modulos[0]?.ativo || !modulos[0].modulo_almoxarifado_epi) throw new ForbiddenException();
    const atores = await tx.$queryRaw<{ cargo_id: number | null }[]>(Prisma.sql`SELECT cargo_id FROM usuarios WHERE id = ${ator.id} AND restaurante_id = ${restauranteId} AND role = 'COLLABORATOR' AND ativo = true AND aprovado = true FOR SHARE`);
    const alvos = await tx.$queryRaw<{ id: number }[]>(Prisma.sql`SELECT id FROM usuarios WHERE id = ${funcionarioId} AND restaurante_id = ${restauranteId} AND role = 'COLLABORATOR' AND ativo = true AND aprovado = true FOR SHARE`);
    if (!atores[0]?.cargo_id || !alvos.length) throw new ForbiddenException();
    const cargos = await tx.$queryRaw<{ id: number }[]>(Prisma.sql`SELECT id FROM cargos WHERE id = ${atores[0].cargo_id} AND restaurante_id = ${restauranteId} AND ativo = true FOR SHARE`);
    if (!cargos.length) throw new ForbiddenException();
    const concessoes = await tx.$queryRaw<{ escopo: string; alvo_id: number | null }[]>(Prisma.sql`SELECT escopo, alvo_id FROM cargo_concessoes WHERE cargo_id = ${atores[0].cargo_id} AND restaurante_id = ${restauranteId} AND acao = 'EPI_ENTREGAS_LER' FOR SHARE`);
    if (!concessoes.length) throw new ForbiddenException();
    const setores = await tx.$queryRaw<{ area_id: number }[]>(Prisma.sql`SELECT area_id FROM area_colaborador WHERE usuario_id = ${funcionarioId} FOR SHARE`);
    if (!concessoes.some((g) => g.escopo === 'TODOS' ||
      (g.escopo === 'FUNCIONARIO' && g.alvo_id === funcionarioId) ||
      (g.escopo === 'SETOR' && setores.some((s) => s.area_id === g.alvo_id)))) throw new ForbiddenException();
  }

  private readonly leituraDelegada = { select: { id: true, restauranteId: true, funcionarioId: true, status: true, statusFisico: true, statusAceite: true, criadoEm: true, entregueFisicamenteEm: true, itens: { select: { id: true, materialNomeSnapshot: true, varianteSnapshot: true, quantidade: true, retornavelSnapshot: true } }, custodias: { select: { id: true, quantidadeEmPosse: true, retornavel: true, iniciadaEm: true } } } } as const;

  async listarDelegado(restauranteId: number, ator: AtorEpi, funcionarioId: number) {
    return this.prisma.$transaction(async (tx) => {
      await this.autorizarLeituraDelegada(tx, restauranteId, ator, funcionarioId);
      return tx.entregaEpi.findMany({ where: { restauranteId, funcionarioId }, ...this.leituraDelegada, orderBy: { criadoEm: 'desc' } });
    });
  }

  async detalheDelegado(restauranteId: number, ator: AtorEpi, id: number, funcionarioId: number = NaN) {
    if (!Number.isSafeInteger(funcionarioId) || !Number.isSafeInteger(id) || id < 1) throw new ForbiddenException();
    return this.prisma.$transaction(async (tx) => {
      await this.autorizarLeituraDelegada(tx, restauranteId, ator, funcionarioId);
      const entrega = await tx.entregaEpi.findFirst({ where: { id, restauranteId, funcionarioId }, ...this.leituraDelegada });
      if (!entrega) throw new ForbiddenException();
      return entrega;
    });
  }

  listarMateriaisEpi(restauranteId: number) { return this.prisma.posicaoMaterialAlmoxarifado.findMany({ where: { restauranteId, ativo: true, material: { ativo: true, categoria: 'EPI' } }, include: { material: { select: { id: true, nome: true, categoria: true, retornavel: true, valorReferencia: true } }, variante: { select: { id: true, tamanho: true, descricao: true } } }, orderBy: [{ material: { nome: 'asc' } }, { id: 'asc' }] }); }

  listar(restauranteId: number, funcionarioId?: number) { return this.prisma.entregaEpi.findMany({ where: { restauranteId, ...(funcionarioId ? { funcionarioId } : {}) }, include: { itens: true, eventos: { orderBy: { criadoEm: 'asc' } }, custodias: true, aceiteTermo: { select: { id: true, termoId: true, aceitoEm: true, hashPdf: true } } }, orderBy: { criadoEm: 'desc' } }); }
  listarCustodias(restauranteId: number, funcionarioId?: number) {
    return this.prisma.custodiaEpiItem.findMany({
      where: { restauranteId, ...(funcionarioId ? { funcionarioId } : {}) },
      include: {
        funcionario: { select: { id: true, nome: true } }, material: { select: { nome: true } },
        entregaItem: { select: { materialNomeSnapshot: true, varianteSnapshot: true } },
        devolucoes: { orderBy: { criadoEm: 'desc' } }, ocorrencias: { orderBy: { criadoEm: 'desc' } },
      }, orderBy: { iniciadaEm: 'desc' },
    });
  }
  async detalhe(restauranteId: number, id: number, funcionarioId?: number) { const entrega = await this.prisma.entregaEpi.findFirst({ where: { id, restauranteId, ...(funcionarioId ? { funcionarioId } : {}) }, include: { itens: true, eventos: { orderBy: { criadoEm: 'asc' } }, custodias: true, aceiteTermo: { select: { id: true, termoId: true, aceitoEm: true, hashPdf: true } } } }); if (!entrega) throw new NotFoundException('Entrega não encontrada'); return entrega; }

  async confirmarEntregaFisica(restauranteId: number, id: number, ator: { id: number; nome?: string; role: string }, chave: string) {
    if (!['ADMIN', 'SUPER_ADMIN'].includes(ator.role)) throw new ForbiddenException();
    if (!chave?.trim()) throw new BadRequestException('Idempotency-Key obrigatório');
    return this.prisma.$transaction(async (tx) => {
      // Serializa confirmações concorrentes da mesma entrega (a 2ª vê ENTREGUE e retorna idempotente).
      await tx.$queryRaw(Prisma.sql`SELECT id FROM entregas_epi WHERE id=${id} AND restaurante_id=${restauranteId} FOR UPDATE`);
      const entrega = await tx.entregaEpi.findFirst({ where: { id, restauranteId }, include: { itens: true } });
      if (!entrega) throw new NotFoundException('Entrega não encontrada');
      if (entrega.statusFisico === 'ENTREGUE') {
        if (entrega.chaveEntregaFisica === chave) return entrega;
        throw new ConflictException('Chave de idempotência já usada com outra confirmação');
      }
      if (entrega.statusFisico !== 'PREPARADA') throw new ConflictException('Entrega não está preparada');
      if (entrega.statusAceite === 'RECUSADO') throw new ConflictException('Entrega recusada eletronicamente; não pode ser confirmada fisicamente');
      if (entrega.itens.some((item) => item.valorReferenciaSnapshot === null || new Prisma.Decimal(item.valorReferenciaSnapshot).lessThanOrEqualTo(0))) throw new ConflictException('Snapshot de valor pendente de saneamento; custódia bloqueada');
      const itens = [...entrega.itens].sort((a, b) => a.posicaoId - b.posicaoId);
      const locked: Record<number, any> = {};
      for (const item of itens) {
        const rows = await tx.$queryRaw<any[]>(Prisma.sql`SELECT id, saldo, material_id, variante_id FROM posicoes_material_almoxarifado WHERE id=${item.posicaoId} AND restaurante_id=${restauranteId} FOR UPDATE`);
        const p = rows[0]; if (!p) throw new NotFoundException('Posição não encontrada');
        const saldo = new Prisma.Decimal(p.saldo); if (saldo.lessThan(item.quantidade)) throw new BadRequestException('Saldo insuficiente'); locked[item.id] = { ...p, saldo };
      }
      const agora = new Date();
      for (const item of itens) {
        const p = locked[item.id]; const novo = p.saldo.minus(item.quantidade);
        await tx.posicaoMaterialAlmoxarifado.update({ where: { id: item.posicaoId }, data: { saldo: novo } });
        await tx.movimentoMaterialAlmoxarifado.create({ data: { restauranteId, posicaoId: item.posicaoId, materialId: item.materialId, varianteId: item.varianteId, tipo: 'SAIDA', quantidade: item.quantidade, saldoAnterior: p.saldo, saldoNovo: novo, motivo: `Entrega EPI #${id}`, responsavelId: ator.id, responsavelNome: ator.nome ?? String(ator.id), chaveIdempotencia: `${chave}:${item.id}` } });
        await tx.custodiaEpiItem.create({ data: { restauranteId, entregaId: id, entregaItemId: item.id, funcionarioId: entrega.funcionarioId, materialId: item.materialId, varianteId: item.varianteId, quantidadeEmPosse: item.quantidade, retornavel: item.retornavelSnapshot, valorReferenciaSnapshot: item.valorReferenciaSnapshot, iniciadaEm: agora } });
      }
      const atualizada = await tx.entregaEpi.update({ where: { id }, data: { statusFisico: 'ENTREGUE', entregueFisicamenteEm: agora, entreguePorId: ator.id, chaveEntregaFisica: chave } });
      await tx.entregaEpiEvento.create({ data: { restauranteId, entregaId: id, tipo: 'ENTREGA_FISICA_CONFIRMADA', atorId: ator.id, metadados: { chave } } });
      return atualizada;
    });
  }

  private async detalheTx(tx: Prisma.TransactionClient, restauranteId: number, id: number, funcionarioId?: number) { return tx.entregaEpi.findFirstOrThrow({ where: { id, restauranteId, ...(funcionarioId ? { funcionarioId } : {}) }, include: { itens: true, eventos: { orderBy: { criadoEm: 'asc' } }, custodias: true } }); }

  async recusar(restauranteId: number, funcionarioId: number, id: number, dto: RecusarEntregaEpiDto) {
    if (!dto.chaveIdempotencia?.trim() || !dto.justificativa?.trim()) throw new BadRequestException('Chave e justificativa obrigatórias');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM entregas_epi WHERE id=${id} AND restaurante_id=${restauranteId} FOR UPDATE`);
      const entrega = await tx.entregaEpi.findFirst({ where: { id, restauranteId, funcionarioId } });
      if (!entrega) throw new NotFoundException('Entrega não encontrada');
      if (entrega.statusFisico !== 'ENTREGUE') throw new ConflictException('Entrega física ainda não foi confirmada');
      const result = await tx.entregaEpi.updateMany({ where: { id, restauranteId, funcionarioId, status: 'PENDENTE', statusAceite: 'PENDENTE' }, data: { status: 'RECUSADO', statusAceite: 'RECUSADO', recusadoEm: new Date(), justificativaRecusa: dto.justificativa, chaveUltimaTransicao: dto.chaveIdempotencia } });
      if (!result.count) throw new ConflictException('Entrega já decidida');
      await tx.entregaEpiEvento.create({ data: { restauranteId, entregaId: id, tipo: 'RECUSA', atorId: funcionarioId, metadados: { chave: dto.chaveIdempotencia, justificativa: dto.justificativa } } });
      await tx.entregaEpiEvento.create({ data: { restauranteId, entregaId: id, tipo: 'DIVERGENCIA', atorId: funcionarioId, metadados: { motivo: 'Recusa após entrega física confirmada', custodiaMantida: true } } });
      return this.detalheTx(tx, restauranteId, id, funcionarioId);
    });
  }

  async devolver(restauranteId: number, ator: { id: number; nome?: string; role: string }, custodiaId: number, dto: { quantidade: number; condicao: 'REUTILIZAVEL' | 'DANIFICADO' | 'INUTILIZADO' | 'OUTRA'; chaveIdempotencia: string; observacao?: string }) {
    if (!['ADMIN', 'SUPER_ADMIN', 'COLLABORATOR'].includes(ator.role)) throw new ForbiddenException();
    if (!dto.chaveIdempotencia?.trim()) throw new BadRequestException('Idempotency-Key obrigatório');
    if (dto.quantidade <= 0) throw new BadRequestException('Quantidade inválida');
    const hashPayload = this.hash({ quantidade: String(dto.quantidade), condicao: dto.condicao, observacao: this.normalized(dto.observacao) });
    try { return await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<any[]>(Prisma.sql`SELECT id, entrega_id, entrega_item_id, funcionario_id, material_id, variante_id, quantidade_em_posse, retornavel FROM custodias_epi_itens WHERE id=${custodiaId} AND restaurante_id=${restauranteId} FOR UPDATE`);
      const c = rows[0]; if (!c) throw new NotFoundException('Custódia não encontrada');
      const previous = await tx.devolucaoEpi.findUnique({ where: { restauranteId_chaveIdempotencia: { restauranteId, chaveIdempotencia: dto.chaveIdempotencia } } });
      if (previous) { if (previous.hashPayload === hashPayload) return previous; throw new ConflictException('Chave de idempotência já usada com payload diferente'); }
      if (ator.role === 'COLLABORATOR' && c.funcionario_id !== ator.id) throw new ForbiddenException();
      const posse = new Prisma.Decimal(c.quantidade_em_posse), quantidade = new Prisma.Decimal(dto.quantidade);
      if (!c.retornavel) throw new BadRequestException('Item não retornável');
      if (quantidade.greaterThan(posse)) throw new BadRequestException('Quantidade maior que a posse');
      const item = await tx.entregaEpiItem.findUnique({ where: { id: c.entrega_item_id } });
      if (!item) throw new NotFoundException('Item da entrega não encontrado');
      await tx.custodiaEpiItem.update({ where: { id: custodiaId }, data: { quantidadeEmPosse: posse.minus(quantidade) } });
      if (dto.condicao === 'REUTILIZAVEL') {
        const p = (await tx.$queryRaw<any[]>(Prisma.sql`SELECT id, saldo FROM posicoes_material_almoxarifado WHERE id=${item.posicaoId} AND restaurante_id=${restauranteId} FOR UPDATE`))[0];
        if (!p) throw new NotFoundException('Posição não encontrada');
        const anterior = new Prisma.Decimal(p.saldo), novo = anterior.plus(quantidade);
        await tx.posicaoMaterialAlmoxarifado.update({ where: { id: p.id }, data: { saldo: novo } });
        await tx.movimentoMaterialAlmoxarifado.create({ data: { restauranteId, posicaoId: p.id, materialId: c.material_id, varianteId: c.variante_id, tipo: 'ENTRADA', quantidade, saldoAnterior: anterior, saldoNovo: novo, motivo: `Devolução EPI #${c.entrega_id}`, responsavelId: ator.id, responsavelNome: ator.nome ?? String(ator.id), chaveIdempotencia: `${dto.chaveIdempotencia}:entrada` } });
      }
      const result = await tx.devolucaoEpi.create({ data: { restauranteId, custodiaId, entregaId: c.entrega_id, quantidade, condicao: dto.condicao, observacao: this.normalized(dto.observacao) || null, chaveIdempotencia: dto.chaveIdempotencia, hashPayload, criadoPorId: ator.id } });
      await tx.entregaEpiEvento.create({ data: { restauranteId, entregaId: c.entrega_id, tipo: 'DEVOLUCAO', atorId: ator.id, metadados: { custodiaId, quantidade: String(quantidade), condicao: dto.condicao, chaveIdempotencia: dto.chaveIdempotencia } } });
      return result;
    }); } catch (error) {
      if ((error as any)?.code !== 'P2002') throw error;
      const previous = await this.prisma.devolucaoEpi.findUnique({ where: { restauranteId_chaveIdempotencia: { restauranteId, chaveIdempotencia: dto.chaveIdempotencia } } });
      if (previous?.hashPayload === hashPayload) return previous;
      throw new ConflictException('Chave de idempotência já usada com payload diferente');
    }
  }

  async registrarOcorrencia(restauranteId: number, ator: { id: number; nome?: string; role: string }, custodiaId: number, dto: { quantidade: number; tipo: 'PERDA' | 'DANO' | 'BAIXA_ADMINISTRATIVA'; descricao: string; chaveIdempotencia: string }) {
    if (!['ADMIN', 'SUPER_ADMIN', 'COLLABORATOR'].includes(ator.role)) throw new ForbiddenException();
    if (!dto.chaveIdempotencia?.trim() || !dto.descricao?.trim()) throw new BadRequestException('Chave e descrição obrigatórias');
    if (dto.quantidade <= 0) throw new BadRequestException('Quantidade inválida');
    const hashPayload = this.hash({ quantidade: String(dto.quantidade), tipo: dto.tipo, descricao: this.normalized(dto.descricao) });
    try { return await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<any[]>(Prisma.sql`SELECT id, entrega_id, funcionario_id, material_id, variante_id, quantidade_em_posse, valor_referencia_snapshot FROM custodias_epi_itens WHERE id=${custodiaId} AND restaurante_id=${restauranteId} FOR UPDATE`);
      const c = rows[0]; if (!c) throw new NotFoundException('Custódia não encontrada');
      const previous = await tx.ocorrenciaEpi.findUnique({ where: { restauranteId_chaveIdempotencia: { restauranteId, chaveIdempotencia: dto.chaveIdempotencia } } });
      if (previous) { if (previous.hashPayload === hashPayload) return previous; throw new ConflictException('Chave de idempotência já usada com payload diferente'); }
      if (ator.role === 'COLLABORATOR' && c.funcionario_id !== ator.id) throw new ForbiddenException();
      const posse = new Prisma.Decimal(c.quantidade_em_posse), quantidade = new Prisma.Decimal(dto.quantidade);
      if (quantidade.greaterThan(posse)) throw new BadRequestException('Quantidade maior que a posse');
      const custoReferencia = new Prisma.Decimal(c.valor_referencia_snapshot).mul(quantidade);
      const result = await tx.ocorrenciaEpi.create({ data: { restauranteId, custodiaId, entregaId: c.entrega_id, tipo: dto.tipo, quantidade, descricao: this.normalized(dto.descricao), chaveIdempotencia: dto.chaveIdempotencia, hashPayload, custoReferencia, criadoPorId: ator.id } });
      await tx.custodiaEpiItem.update({ where: { id: custodiaId }, data: { quantidadeEmPosse: posse.minus(quantidade) } });
      await tx.entregaEpiEvento.create({ data: { restauranteId, entregaId: c.entrega_id, tipo: dto.tipo === 'BAIXA_ADMINISTRATIVA' ? 'BAIXA_ADMINISTRATIVA' : 'OCORRENCIA_PERDA_DANO', atorId: ator.id, metadados: { custodiaId, quantidade: String(quantidade), tipo: dto.tipo, chaveIdempotencia: dto.chaveIdempotencia } } });
      return result;
    }); } catch (error) {
      if ((error as any)?.code !== 'P2002') throw error;
      const previous = await this.prisma.ocorrenciaEpi.findUnique({ where: { restauranteId_chaveIdempotencia: { restauranteId, chaveIdempotencia: dto.chaveIdempotencia } } });
      if (previous?.hashPayload === hashPayload) return previous;
      throw new ConflictException('Chave de idempotência já usada com payload diferente');
    }
  }

  // Cancelamento só antes da entrega física (NAO_ENTREGUE); depois, 409.
  async cancelar(restauranteId: number, id: number, ator: { id: number }, chaveIdempotencia: string) {
    if (!chaveIdempotencia?.trim()) throw new BadRequestException('Idempotency-Key obrigatório');
    const hashTransicao = this.hash({ status: 'CANCELADO', justificativa: '' });
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.entregaEpi.updateMany({ where: { id, restauranteId, status: 'PENDENTE', statusFisico: 'PREPARADA' }, data: { status: 'CANCELADO', statusFisico: 'NAO_ENTREGUE', chaveUltimaTransicao: chaveIdempotencia, hashUltimaTransicao: hashTransicao, canceladoEm: new Date() } });
      if (!result.count) { const e = await tx.entregaEpi.findFirst({ where: { id, restauranteId } }); if (!e) throw new NotFoundException('Entrega não encontrada'); if (e.chaveUltimaTransicao === chaveIdempotencia && e.hashUltimaTransicao === hashTransicao) return this.detalheTx(tx, restauranteId, id); if (e.chaveUltimaTransicao === chaveIdempotencia) throw new ConflictException('Chave de idempotência já usada com payload diferente'); throw new ConflictException(e.statusFisico === 'ENTREGUE' ? 'Entrega física já confirmada; não pode ser cancelada' : 'Entrega não está pendente'); }
      await tx.entregaEpiEvento.create({ data: { restauranteId, entregaId: id, tipo: 'CANCELADA', atorId: ator.id, metadados: { chave: chaveIdempotencia } } });
      return this.detalheTx(tx, restauranteId, id);
    });
  }
}
