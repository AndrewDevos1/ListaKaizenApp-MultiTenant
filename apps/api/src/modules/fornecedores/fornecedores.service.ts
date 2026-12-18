import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { CreateFornecedorDto } from './dto/create-fornecedor.dto';
import { UpdateFornecedorDto } from './dto/update-fornecedor.dto';
import { normalizarNomeFornecedor, serializarFornecedoresCsv } from './fornecedores-csv';

const CAMPOS_TEXTO = ['cnpj', 'telefone', 'email', 'contato', 'meioEnvio', 'responsavel', 'observacao'] as const;
const INCLUDE_LISTAS = { listas: { include: { lista: { select: { id: true, nome: true } } } } } as const;
const dup = (e: any) => e?.code === 'P2002';
const MSG_DUP = 'Já existe fornecedor com este nome neste restaurante';

/** undefined = preservar; null/"" = limpar; demais = valor aparado. */
const texto = (v: unknown) => (v === undefined ? undefined : v === null || (typeof v === 'string' && v.trim() === '') ? null : (v as string).trim());

@Injectable()
export class FornecedoresService {
  constructor(private prisma: PrismaService) {}

  private view<T extends { listas?: { lista: { id: number; nome: string } }[] }>(f: T) {
    return { ...f, listas: (f.listas ?? []).map((x) => x.lista) };
  }

  private dados(dto: Partial<CreateFornecedorDto> & { ativo?: boolean }) {
    const data: Record<string, unknown> = {};
    if (dto.nome !== undefined) {
      data.nome = dto.nome.trim();
      data.nomeNormalizado = normalizarNomeFornecedor(dto.nome);
    }
    for (const k of CAMPOS_TEXTO) {
      const v = texto(dto[k]);
      if (v !== undefined) data[k] = v;
    }
    if (dto.ativo !== undefined) data.ativo = dto.ativo;
    return data;
  }

  /** Todas as listas devem existir, não estar deletadas e pertencer ao restaurante. */
  private async validarListas(listaIds: number[] | undefined, restauranteId: number): Promise<number[] | undefined> {
    if (listaIds === undefined) return undefined;
    const ids = [...new Set(listaIds)];
    if (ids.length) {
      const ok = await this.prisma.lista.findMany({ where: { id: { in: ids }, restauranteId, deletado: false }, select: { id: true } });
      if (ok.length !== ids.length) throw new BadRequestException('Lista inválida para este restaurante');
    }
    return ids;
  }

  private async leituraDelegada<T>(restauranteId: number, actorId: number, read: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const tenant = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM restaurantes WHERE id = ${restauranteId} AND ativo = true FOR SHARE`;
      const users = await tx.$queryRaw<{ cargo_id: number | null }[]>`SELECT cargo_id FROM usuarios WHERE id = ${actorId} AND restaurante_id = ${restauranteId} AND role = 'COLLABORATOR' AND ativo = true AND aprovado = true FOR SHARE`;
      if (!tenant.length || !users[0]?.cargo_id) throw new ForbiddenException();
      const grants = await tx.$queryRaw<{ id: number }[]>`SELECT g.id FROM cargos c JOIN cargo_concessoes g ON g.cargo_id = c.id AND g.restaurante_id = c.restaurante_id WHERE c.id = ${users[0].cargo_id} AND c.restaurante_id = ${restauranteId} AND c.ativo = true AND g.acao = 'FORNECEDOR_LER' AND g.escopo = 'TODOS' AND g.alvo_id IS NULL FOR SHARE OF c, g`;
      if (!grants.length) throw new ForbiddenException();
      return read(tx);
    });
  }

  async findAll(restauranteId: number, ativo?: boolean, actorId?: number) {
    if (actorId !== undefined) return this.leituraDelegada(restauranteId, actorId, async (tx) => {
      const r = await tx.fornecedor.findMany({ where: { restauranteId, ...(ativo !== undefined ? { ativo } : {}) }, include: { _count: { select: { itens: true } }, ...INCLUDE_LISTAS }, orderBy: { nome: 'asc' } });
      return r.map((f) => this.view(f));
    });
    const r = await this.prisma.fornecedor.findMany({
      where: {
        restauranteId,
        ...(ativo !== undefined ? { ativo } : {}),
      },
      include: {
        _count: { select: { itens: true } },
        ...INCLUDE_LISTAS,
      },
      orderBy: { nome: 'asc' },
    });
    return r.map((f) => this.view(f));
  }

  async findOne(id: number, restauranteId: number, actorId?: number) {
    if (actorId !== undefined) return this.leituraDelegada(restauranteId, actorId, async (tx) => {
      const fornecedor = await tx.fornecedor.findFirst({ where: { id, restauranteId }, include: { itens: { select: { id: true, nome: true, unidadeMedida: true } }, ...INCLUDE_LISTAS } });
      if (!fornecedor) throw new NotFoundException('Fornecedor não encontrado');
      return this.view(fornecedor);
    });
    const fornecedor = await this.prisma.fornecedor.findFirst({
      where: { id, restauranteId },
      include: {
        itens: { select: { id: true, nome: true, unidadeMedida: true } },
        ...INCLUDE_LISTAS,
      },
    });
    if (!fornecedor) {
      throw new NotFoundException('Fornecedor não encontrado');
    }
    return this.view(fornecedor);
  }

  async listasDisponiveis(restauranteId: number) {
    return this.prisma.lista.findMany({
      where: { restauranteId, deletado: false },
      select: { id: true, nome: true },
      orderBy: { nome: 'asc' },
    });
  }

  async create(dto: CreateFornecedorDto, restauranteId: number) {
    const ids = await this.validarListas(dto.listaIds, restauranteId);
    try {
      const criado = await this.prisma.fornecedor.create({
        data: {
          ...(this.dados(dto) as any),
          restauranteId,
          ...(ids?.length ? { listas: { create: ids.map((listaId) => ({ listaId })) } } : {}),
        },
        include: INCLUDE_LISTAS,
      });
      return this.view(criado);
    } catch (e) {
      if (dup(e)) throw new ConflictException(MSG_DUP);
      throw e;
    }
  }

  async update(id: number, dto: UpdateFornecedorDto, restauranteId: number) {
    await this.findOne(id, restauranteId);
    const ids = await this.validarListas(dto.listaIds, restauranteId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.fornecedor.update({ where: { id }, data: this.dados(dto) as any });
        if (ids !== undefined) {
          await tx.fornecedorLista.deleteMany({ where: { fornecedorId: id, listaId: { notIn: ids } } });
          if (ids.length) {
            await tx.fornecedorLista.createMany({ data: ids.map((listaId) => ({ fornecedorId: id, listaId })), skipDuplicates: true });
          }
        }
        const atual = await tx.fornecedor.findFirst({
          where: { id, restauranteId },
          include: { itens: { select: { id: true, nome: true, unidadeMedida: true } }, ...INCLUDE_LISTAS },
        });
        return this.view(atual!);
      });
    } catch (e) {
      if (dup(e)) throw new ConflictException(MSG_DUP);
      throw e;
    }
  }

  async remove(id: number, restauranteId: number) {
    await this.findOne(id, restauranteId);
    return this.prisma.fornecedor.update({
      where: { id },
      data: { ativo: false },
    });
  }

  async exportarCsv(restauranteId: number): Promise<string> {
    const fornecedores = await this.prisma.fornecedor.findMany({
      where: { restauranteId },
      orderBy: { nome: 'asc' },
    });
    return serializarFornecedoresCsv(fornecedores);
  }
}
