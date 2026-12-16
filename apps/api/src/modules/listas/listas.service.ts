import {
  Injectable,
  NotFoundException,
  ConflictException,
  UnprocessableEntityException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma, StatusSubmissao } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateListaDto } from './dto/create-lista.dto';
import { CriarListaComCatalogoDto, ItemSelecionadoCatalogoDto } from './dto/catalogo-lista.dto';
import { itemDisponivel } from '../items/catalogo-listas';
import { UpdateListaDto } from './dto/update-lista.dto';
import { AtualizarEstoqueDto } from './dto/atualizar-estoque.dto';
import { UpdateItemRefDto } from './dto/update-item-ref.dto';
import { UpdateMaeItemDto } from './dto/update-mae-item.dto';
import { CopyMoveItemsDto } from './dto/copy-move-items.dto';
import { registrarSubmissaoEmLoteConsolidado } from '../submissoes/lote-consolidado.helper';
import { NotificacoesService } from '../notificacoes/notificacoes.service';

@Injectable()
export class ListasService {
  constructor(
    private prisma: PrismaService,
    private notificacoes: NotificacoesService,
  ) {}

  private normalizarNomeGrupo(nomeGrupo: string) {
    const nome = (nomeGrupo || '').trim();
    if (!nome) {
      throw new BadRequestException('Nome do grupo é obrigatório');
    }
    if (nome.length > 120) {
      throw new BadRequestException('Nome do grupo deve ter no máximo 120 caracteres');
    }
    return nome;
  }

  private async findGrupoOrFail(grupoId: number, restauranteId: number) {
    const grupo = await this.prisma.listaGrupo.findFirst({
      where: { id: grupoId, restauranteId },
    });
    if (!grupo) {
      throw new NotFoundException('Grupo não encontrado');
    }
    return grupo;
  }

  private async validarListasParaVinculoGrupo(
    listaIds: number[],
    restauranteId: number,
    grupoIdDestino?: number,
  ) {
    const ids = Array.from(new Set(listaIds));
    if (ids.length === 0) {
      return ids;
    }

    const listas = await this.prisma.lista.findMany({
      where: {
        id: { in: ids },
        restauranteId,
        deletado: false,
      },
      select: {
        id: true,
        grupoId: true,
        listaPaiId: true,
        _count: { select: { sublistas: true } },
      },
    });

    if (listas.length !== ids.length) {
      throw new NotFoundException('Uma ou mais listas não foram encontradas');
    }

    for (const lista of listas) {
      if (lista.listaPaiId) {
        throw new ConflictException(
          'Lista vinculada como sublista não pode participar de grupo',
        );
      }
      if (lista._count.sublistas > 0) {
        throw new ConflictException(
          'Lista pai com sublistas não pode ser vinculada a grupo',
        );
      }
      if (lista.grupoId && lista.grupoId !== grupoIdDestino) {
        throw new ConflictException(
          'Uma ou mais listas já pertencem a outro grupo',
        );
      }
    }

    return ids;
  }

  private async validarUsuariosDoRestaurante(
    usuarioIds: number[],
    restauranteId: number,
  ) {
    const idsUnicos = Array.from(new Set(usuarioIds));
    if (idsUnicos.length === 0) {
      return idsUnicos;
    }

    const usuarios = await this.prisma.usuario.findMany({
      where: { id: { in: idsUnicos }, restauranteId },
      select: { id: true },
    });

    if (usuarios.length !== idsUnicos.length) {
      throw new NotFoundException(
        'Um ou mais colaboradores não pertencem ao restaurante informado',
      );
    }

    return idsUnicos;
  }

  async create(dto: CreateListaDto, restauranteId: number) {
    const { colaboradorIds, ...rest } = dto;
    const idsValidos = await this.validarUsuariosDoRestaurante(
      colaboradorIds ?? [],
      restauranteId,
    );

    const lista = await this.prisma.lista.create({
      data: { ...rest, restauranteId },
    });
    if (idsValidos.length > 0) {
      await this.prisma.listaColaborador.createMany({
        data: idsValidos.map((uid) => ({ listaId: lista.id, usuarioId: uid })),
        skipDuplicates: true,
      });
    }
    return lista;
  }

  private async validarCatalogo(tx: Prisma.TransactionClient, itens: ItemSelecionadoCatalogoDto[], restauranteId: number) {
    if (!Array.isArray(itens) || itens.length > 200 || itens.some((item) =>
      !item || !Number.isSafeInteger(item.itemId) || item.itemId < 1 ||
      !Number.isFinite(item.quantidadeMinima) || item.quantidadeMinima < 0)) {
      throw new BadRequestException('Seleção de catálogo inválida');
    }
    const ids = itens.map((item) => item.itemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('A seleção contém itens repetidos');
    if (!ids.length) return;
    const validos = await tx.item.findMany({
      where: { id: { in: ids }, ...itemDisponivel(restauranteId) },
      select: { id: true },
    });
    if (validos.length !== ids.length) throw new NotFoundException('Um ou mais itens não estão disponíveis neste restaurante');
  }

  private conflitoCatalogo(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
      throw new ConflictException('A lista mudou durante a operação. Atualize e tente novamente.');
    }
    throw error;
  }

  async criarComCatalogo(dto: CriarListaComCatalogoDto, restauranteId: number, usuarioId: number) {
    const { itens, colaboradorIds, nome, descricao, areaId, chaveIdempotencia } = dto;
    if (typeof nome !== 'string' || !nome.trim() || !Array.isArray(itens) || itens.length > 200 ||
      itens.some(item => !item || !Number.isSafeInteger(item.itemId) || item.itemId < 1 ||
        !Number.isFinite(item.quantidadeMinima) || item.quantidadeMinima < 0) ||
      !Number.isSafeInteger(usuarioId) || usuarioId < 1 ||
      typeof chaveIdempotencia !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(chaveIdempotencia)) {
      throw new BadRequestException('Dados da criação da lista inválidos');
    }
    const colaboradores = [...new Set(colaboradorIds ?? [])].sort((a, b) => a - b);
    const payloadHash = createHash('sha256').update(JSON.stringify({
      nome, descricao: descricao ?? null, areaId: areaId ?? null, colaboradores,
      itens: itens.map(({ itemId, quantidadeMinima }) => ({ itemId, quantidadeMinima })).sort((a, b) => a.itemId - b.itemId),
    })).digest('hex');
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Serialize creation retries by tenant, actor and UUID. READ COMMITTED
        // ensures the lookup after acquiring the lock sees the previous commit.
        const chaveLock = 'catalogo-lista:' + restauranteId + ':' + usuarioId + ':' + chaveIdempotencia;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(82::int, hashtext(${chaveLock}))`;
        const anterior = await tx.appLog.findFirst({
          where: { restauranteId, usuarioId, acao: 'CRIAR_LISTA_CATALOGO', detalhes: { path: ['chaveIdempotencia'], equals: chaveIdempotencia } },
          select: { entidadeId: true, detalhes: true },
        });
        if (anterior) {
          if ((anterior.detalhes as Prisma.JsonObject | null)?.payloadHash !== payloadHash) {
            throw new ConflictException('Esta tentativa já criou uma lista com outros dados. Confira a lista antes de iniciar nova criação.');
          }
          const existente = anterior.entidadeId && await tx.lista.findFirst({
            where: { id: anterior.entidadeId, restauranteId, deletado: false },
          });
          if (!existente) throw new ConflictException('Esta tentativa já criou uma lista que não está mais disponível.');
          return existente;
        }
        await this.validarCatalogo(tx, itens, restauranteId);
        if (areaId != null && !await tx.area.findFirst({ where: { id: areaId, restauranteId }, select: { id: true } })) {
          throw new NotFoundException('Área não encontrada');
        }
        if (colaboradores.length && (await tx.usuario.count({ where: { id: { in: colaboradores }, restauranteId } })) !== colaboradores.length) {
          throw new NotFoundException('Um ou mais colaboradores não pertencem ao restaurante');
        }
        const lista = await tx.lista.create({ data: { nome, descricao, areaId, restauranteId } });
        if (colaboradores.length) await tx.listaColaborador.createMany({
          data: colaboradores.map((usuarioId) => ({ listaId: lista.id, usuarioId })),
        });
        if (itens.length) await tx.listaItemRef.createMany({
          data: itens.map(({ itemId, quantidadeMinima }) => ({ listaId: lista.id, itemId, quantidadeMinima })),
        });
        // Audit + retry marker are committed together with the list.
        await tx.appLog.create({ data: {
          restauranteId, usuarioId, acao: 'CRIAR_LISTA_CATALOGO', entidade: 'Lista', entidadeId: lista.id,
          detalhes: { chaveIdempotencia, payloadHash },
        } });
        return lista;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } catch (error) { return this.conflitoCatalogo(error); }
  }

  async adicionarCatalogo(listaId: number, itens: ItemSelecionadoCatalogoDto[], restauranteId: number) {
    if (!itens?.length) throw new BadRequestException('Selecione ao menos um item');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const lista = await tx.lista.findFirst({ where: { id: listaId, restauranteId, deletado: false }, select: { id: true } });
        if (!lista) throw new NotFoundException('Lista não encontrada');
        await this.validarCatalogo(tx, itens, restauranteId);
        const resultado = await tx.listaItemRef.createMany({
          data: itens.map(({ itemId, quantidadeMinima }) => ({ listaId, itemId, quantidadeMinima })),
          skipDuplicates: true,
        });
        // Retrying is idempotent: existing references (and quantities) are never overwritten.
        return { adicionados: resultado.count, duplicados: itens.length - resultado.count };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) { return this.conflitoCatalogo(error); }
  }

  async findAll(restauranteId: number) {
    return this.prisma.lista.findMany({
      where: { restauranteId, deletado: false },
      include: {
        area: { select: { id: true, nome: true } },
        grupo: { select: { id: true, nome: true } },
        listaPai: { select: { id: true, nome: true } },
        sublistas: {
          where: { deletado: false },
          select: { id: true, nome: true },
          orderBy: { nome: 'asc' },
        },
        _count: { select: { colaboradores: true, itensRef: true, sublistas: true } },
        itensRef: {
          orderBy: { id: 'asc' },
          include: { item: { select: { nome: true, unidadeMedida: true } } },
        },
      },
      orderBy: { criadoEm: 'desc' },
    });
  }

  async findAllGrupos(restauranteId: number) {
    return this.prisma.listaGrupo.findMany({
      where: { restauranteId },
      include: {
        listas: {
          where: { deletado: false },
          select: { id: true, nome: true },
          orderBy: { nome: 'asc' },
        },
        _count: { select: { listas: true } },
      },
      orderBy: { nome: 'asc' },
    });
  }

  async createGrupo(
    nomeGrupo: string,
    listaIds: number[],
    restauranteId: number,
  ) {
    const nome = this.normalizarNomeGrupo(nomeGrupo);
    const idsValidos = Array.from(new Set(listaIds ?? [])).sort((a, b) => a - b);

    const grupo = await this.prisma.$transaction(async (tx) => {
      for (const listaId of idsValidos) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(70::int, ${listaId}::int)`;
      }
      const listas = await tx.lista.findMany({
        where: { id: { in: idsValidos }, restauranteId, deletado: false },
        select: { id: true, grupoId: true, listaPaiId: true, _count: { select: { sublistas: true } } },
      });
      if (listas.length !== idsValidos.length) {
        throw new NotFoundException('Uma ou mais listas não foram encontradas');
      }
      if (listas.some((lista) => lista.listaPaiId || lista._count.sublistas > 0 || lista.grupoId)) {
        throw new ConflictException('Listas em grupo ou hierarquia não podem ser agrupadas');
      }
      const criado = await tx.listaGrupo.create({ data: { nome, restauranteId } });
      if (idsValidos.length > 0) {
        await tx.lista.updateMany({
          where: { id: { in: idsValidos }, restauranteId },
          data: { grupoId: criado.id, listaPaiId: null, nomeGrupo: null },
        });
      }
      return criado;
    });

    return this.prisma.listaGrupo.findUnique({
      where: { id: grupo.id },
      include: {
        listas: {
          where: { deletado: false },
          select: { id: true, nome: true },
          orderBy: { nome: 'asc' },
        },
        _count: { select: { listas: true } },
      },
    });
  }

  async renomearGrupo(grupoId: number, nomeGrupo: string, restauranteId: number) {
    await this.findGrupoOrFail(grupoId, restauranteId);
    const nome = this.normalizarNomeGrupo(nomeGrupo);
    return this.prisma.listaGrupo.update({
      where: { id: grupoId },
      data: { nome },
      include: {
        listas: {
          where: { deletado: false },
          select: { id: true, nome: true },
          orderBy: { nome: 'asc' },
        },
        _count: { select: { listas: true } },
      },
    });
  }

  async deletarGrupo(grupoId: number, restauranteId: number) {
    await this.findGrupoOrFail(grupoId, restauranteId);
    await this.prisma.$transaction([
      this.prisma.lista.updateMany({
        where: { grupoId, restauranteId },
        data: { grupoId: null },
      }),
      this.prisma.listaGrupo.delete({
        where: { id: grupoId },
      }),
    ]);
    return { ok: true };
  }

  async adicionarListaAoGrupo(
    grupoId: number,
    listaId: number,
    restauranteId: number,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(70::int, ${listaId}::int)`;
      const [grupo, lista] = await Promise.all([
        tx.listaGrupo.findFirst({ where: { id: grupoId, restauranteId } }),
        tx.lista.findFirst({
          where: { id: listaId, restauranteId, deletado: false },
          select: {
            id: true,
            grupoId: true,
            listaPaiId: true,
            _count: { select: { sublistas: true } },
          },
        }),
      ]);
      if (!grupo || !lista) throw new NotFoundException('Grupo ou lista não encontrado');
      if (lista.listaPaiId || lista._count.sublistas > 0) {
        throw new ConflictException('Listas em hierarquia não podem participar de grupo');
      }
      if (lista.grupoId && lista.grupoId !== grupoId) {
        throw new ConflictException('A lista já pertence a outro grupo');
      }
      await tx.lista.update({
        where: { id: listaId },
        data: { grupoId, listaPaiId: null, nomeGrupo: null },
      });
    });

    return this.prisma.listaGrupo.findUnique({
      where: { id: grupoId },
      include: {
        listas: {
          where: { deletado: false },
          select: { id: true, nome: true },
          orderBy: { nome: 'asc' },
        },
        _count: { select: { listas: true } },
      },
    });
  }

  async removerListaDoGrupo(
    grupoId: number,
    listaId: number,
    restauranteId: number,
  ) {
    await this.findGrupoOrFail(grupoId, restauranteId);

    const lista = await this.prisma.lista.findFirst({
      where: { id: listaId, restauranteId, grupoId, deletado: false },
      select: { id: true },
    });
    if (!lista) {
      throw new NotFoundException('Lista não está vinculada a este grupo');
    }

    const { removerGrupo } = await this.prisma.$transaction(async (tx) => {
      await tx.lista.update({
        where: { id: listaId },
        data: { grupoId: null },
      });

      const restantes = await tx.lista.count({
        where: { grupoId, restauranteId, deletado: false },
      });

      if (restantes === 0) {
        await tx.listaGrupo.delete({ where: { id: grupoId } });
        return { removerGrupo: true };
      }

      return { removerGrupo: false };
    });

    return { ok: true, grupoRemovido: removerGrupo };
  }

  async atualizarListaPai(
    listaId: number,
    listaPaiId: number | null,
    restauranteId: number,
    manterPaiAtual = false,
    listaPaiEsperadaId?: number,
    data: Prisma.ListaUncheckedUpdateInput = {},
  ) {
    if (listaPaiId === listaId) {
      throw new ConflictException('Uma lista não pode ser sublista dela mesma');
    }

    return this.prisma.$transaction(async (tx) => {
      const ids = [listaId, listaPaiId, listaPaiEsperadaId]
        .filter((id): id is number => id !== null && id !== undefined)
        .sort((a, b) => a - b);
      for (const id of Array.from(new Set(ids))) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(70::int, ${id}::int)`;
      }

      const listas = await tx.lista.findMany({
        where: { id: { in: Array.from(new Set(ids)) }, restauranteId, deletado: false },
        select: {
          id: true,
          grupoId: true,
          listaPaiId: true,
          _count: { select: { sublistas: true } },
        },
      });
      const lista = listas.find((item) => item.id === listaId);
      const pai = listas.find((item) => item.id === listaPaiId);
      if (!lista || (listaPaiId !== null && !pai)) {
        throw new NotFoundException('Lista pai ou sublista não encontrada');
      }
      if (listaPaiEsperadaId !== undefined && lista.listaPaiId !== listaPaiEsperadaId) {
        throw new NotFoundException('Sublista não encontrada para a lista mãe');
      }
      if (manterPaiAtual && lista.listaPaiId) {
        throw new ConflictException('Hierarquia permite somente lista mãe e sublistas diretas');
      }
      if (listaPaiId !== null) {
        if (lista.grupoId || pai!.grupoId) {
          throw new ConflictException('Listas em grupo não podem participar de hierarquia');
        }
        if (pai!.listaPaiId || lista._count.sublistas > 0) {
          throw new ConflictException('Hierarquia permite somente lista mãe e sublistas diretas');
        }
      }

      return tx.lista.update({ where: { id: listaId }, data: { ...data, listaPaiId } });
    });
  }

  async vincularSublista(
    listaPaiId: number,
    sublistaId: number,
    restauranteId: number,
  ) {
    return this.atualizarListaPai(sublistaId, listaPaiId, restauranteId, true);
  }

  async desvincularSublista(
    listaPaiId: number,
    sublistaId: number,
    restauranteId: number,
  ) {
    return this.atualizarListaPai(sublistaId, null, restauranteId, false, listaPaiId);
  }

  async findAllDeleted(restauranteId: number) {
    return this.prisma.lista.findMany({
      where: { restauranteId, deletado: true },
      include: { _count: { select: { itensRef: true } } },
      orderBy: { criadoEm: 'desc' },
    });
  }

  async restore(id: number, restauranteId: number) {
    const lista = await this.prisma.lista.findFirst({
      where: { id, restauranteId, deletado: true },
    });
    if (!lista) throw new NotFoundException('Lista não encontrada na lixeira');
    return this.prisma.lista.update({ where: { id }, data: { deletado: false } });
  }

  async permanentDelete(id: number, restauranteId: number) {
    const lista = await this.prisma.lista.findFirst({
      where: { id, restauranteId, deletado: true },
    });
    if (!lista) throw new NotFoundException('Lista não encontrada na lixeira');
    return this.prisma.lista.delete({ where: { id } });
  }

  async findOne(id: number, restauranteId: number) {
    const lista = await this.prisma.lista.findFirst({
      where: { id, restauranteId, deletado: false },
      include: {
        colaboradores: {
          include: { usuario: { select: { id: true, nome: true, email: true } } },
        },
        itensRef: {
          include: { item: true },
        },
      },
    });
    if (!lista) {
      throw new NotFoundException('Lista não encontrada');
    }
    return lista;
  }

  async findOneForColaborador(
    id: number,
    restauranteId: number,
    usuarioId: number,
  ) {
    const lista = await this.prisma.lista.findFirst({
      where: {
        id,
        restauranteId,
        deletado: false,
        colaboradores: { some: { usuarioId } },
      },
      include: {
        colaboradores: {
          include: { usuario: { select: { id: true, nome: true, email: true } } },
        },
        itensRef: {
          include: { item: true },
        },
      },
    });

    if (!lista) {
      throw new NotFoundException('Lista não encontrada para o colaborador');
    }

    return lista;
  }

  private async validarAtribuicaoColaborador(
    listaId: number,
    usuarioId: number,
    restauranteId: number,
  ) {
    const vinculo = await this.prisma.listaColaborador.findFirst({
      where: {
        listaId,
        usuarioId,
        lista: {
          restauranteId,
          deletado: false,
        },
      },
      select: { id: true },
    });

    if (!vinculo) {
      throw new NotFoundException('Lista não encontrada para o colaborador');
    }
  }

  async update(id: number, dto: UpdateListaDto, restauranteId: number) {
    const { colaboradorIds, listaPaiId, ...data } = dto;
    if (listaPaiId !== undefined) {
      return this.atualizarListaPai(id, listaPaiId, restauranteId, false, undefined, data);
    }
    await this.findOne(id, restauranteId);
    return this.prisma.lista.update({ where: { id }, data });
  }

  async remove(id: number, restauranteId: number) {
    await this.findOne(id, restauranteId);
    return this.prisma.lista.update({
      where: { id },
      data: { deletado: true },
    });
  }

  // Colaboradores
  async addColaborador(listaId: number, usuarioId: number, restauranteId: number) {
    await this.findOne(listaId, restauranteId);

    await this.validarUsuariosDoRestaurante([usuarioId], restauranteId);

    const existing = await this.prisma.listaColaborador.findUnique({
      where: { listaId_usuarioId: { listaId, usuarioId } },
    });
    if (existing) {
      throw new ConflictException('Colaborador já vinculado a esta lista');
    }

    return this.prisma.listaColaborador.create({
      data: { listaId, usuarioId },
      include: { usuario: { select: { id: true, nome: true, email: true } } },
    });
  }

  async removeColaborador(listaId: number, usuarioId: number, restauranteId: number) {
    await this.findOne(listaId, restauranteId);

    const record = await this.prisma.listaColaborador.findUnique({
      where: { listaId_usuarioId: { listaId, usuarioId } },
    });
    if (!record) {
      throw new NotFoundException('Colaborador não vinculado a esta lista');
    }

    return this.prisma.listaColaborador.delete({
      where: { id: record.id },
    });
  }

  // Item refs
  async addItemRef(
    listaId: number,
    itemId: number,
    quantidadeMinima: number,
    restauranteId: number,
  ) {
    await this.findOne(listaId, restauranteId);

    const item = await this.prisma.item.findFirst({
      where: { id: itemId, restauranteId },
      select: { id: true },
    });
    if (!item) {
      throw new NotFoundException('Item não encontrado');
    }

    const existing = await this.prisma.listaItemRef.findUnique({
      where: { listaId_itemId: { listaId, itemId } },
    });
    if (existing) {
      throw new ConflictException('Item já está nesta lista');
    }

    return this.prisma.listaItemRef.create({
      data: { listaId, itemId, quantidadeMinima },
      include: { item: true },
    });
  }

  async removeItemRef(listaId: number, itemId: number, restauranteId: number) {
    await this.findOne(listaId, restauranteId);

    const record = await this.prisma.listaItemRef.findUnique({
      where: { listaId_itemId: { listaId, itemId } },
    });
    if (!record) {
      throw new NotFoundException('Item não está nesta lista');
    }

    return this.prisma.listaItemRef.delete({
      where: { id: record.id },
    });
  }

  async getListaItens(listaId: number, restauranteId: number) {
    await this.findOne(listaId, restauranteId);

    return this.prisma.listaItemRef.findMany({
      where: { listaId },
      include: { item: true },
      orderBy: { item: { nome: 'asc' } },
    });
  }

  // Collaborator: minhas listas
  async getMinhasListas(userId: number, restauranteId: number) {
    return this.prisma.lista.findMany({
      where: {
        restauranteId,
        deletado: false,
        colaboradores: { some: { usuarioId: userId } },
      },
      include: {
        _count: { select: { itensRef: true } },
      },
      orderBy: { nome: 'asc' },
    });
  }

  // Tarefa 1.1 — Atualizar estoque (colaborador)
  async atualizarEstoque(
    listaId: number,
    restauranteId: number,
    dto: AtualizarEstoqueDto,
    usuarioId: number,
  ) {
    const ids = dto.itens.map((item) => item.itemRefId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Item repetido na contagem');

    return this.prisma.$transaction(async (tx) => {
      const atribuicao = await tx.listaColaborador.findFirst({
        where: { listaId, usuarioId, lista: { restauranteId, deletado: false } },
        select: { id: true },
      });
      if (!atribuicao) throw new NotFoundException('Lista não encontrada para o colaborador');

      // Ordem estável impede deadlock com recebimento e outra contagem parcial.
      const refs = await tx.$queryRaw<{ id: number; quantidade_atual: number }[]>(Prisma.sql`
        SELECT id, quantidade_atual FROM lista_item_ref
        WHERE lista_id = ${listaId} AND id IN (${Prisma.join([...ids].sort((a, b) => a - b))})
        ORDER BY id FOR UPDATE
      `);
      if (refs.length !== ids.length) throw new NotFoundException('Um ou mais itens não pertencem à lista informada');
      const atuais = new Map(refs.map((ref) => [ref.id, Number(ref.quantidade_atual)]));
      for (const item of dto.itens) {
        if (item.quantidadeEsperada !== undefined && atuais.get(item.itemRefId) !== item.quantidadeEsperada) {
          throw new ConflictException('Estoque alterado por outra operação; recarregue a lista e tente novamente');
        }
      }
      return Promise.all(dto.itens.map((item) => tx.listaItemRef.update({
        where: { id: item.itemRefId },
        data: { quantidadeAtual: item.quantidadeAtual },
        include: { item: true },
      })));
    });
  }

  // Tarefa 2.4 — Atualizar configuração de item ref (usaThreshold, qtdFardo, quantidadeMinima)
  async updateItemRef(
    listaId: number,
    itemRefId: number,
    dto: UpdateItemRefDto,
    restauranteId: number,
  ) {
    // Verificar que a lista pertence ao restaurante
    await this.findOne(listaId, restauranteId);

    // Verificar que o itemRef pertence à lista
    const itemRef = await this.prisma.listaItemRef.findFirst({
      where: { id: itemRefId, listaId },
    });
    if (!itemRef) {
      throw new NotFoundException('Item não encontrado nesta lista');
    }

    return this.prisma.listaItemRef.update({
      where: { id: itemRefId },
      data: dto,
      include: { item: { select: { id: true, nome: true, unidadeMedida: true } } },
    });
  }

  // Assign todos os colaboradores de uma vez (substitui os atuais)
  async assign(listaId: number, colaboradorIds: number[], restauranteId: number) {
    await this.findOne(listaId, restauranteId);

    const idsValidos = await this.validarUsuariosDoRestaurante(
      colaboradorIds,
      restauranteId,
    );

    await this.prisma.listaColaborador.deleteMany({ where: { listaId } });
    if (idsValidos.length > 0) {
      await this.prisma.listaColaborador.createMany({
        data: idsValidos.map((uid) => ({ listaId, usuarioId: uid })),
        skipDuplicates: true,
      });
    }
    return { ok: true };
  }

  // Deletar permanentemente em lote (da lixeira)
  async permanentDeleteBatch(ids: number[], restauranteId: number) {
    const valid = await this.prisma.lista.findMany({
      where: { id: { in: ids }, restauranteId, deletado: true },
      select: { id: true },
    });
    const validIds = valid.map((l) => l.id);
    await this.prisma.lista.deleteMany({ where: { id: { in: validIds } } });
    return { deletados: validIds.length };
  }

  // Exportar itens como CSV
  async exportCsv(listaId: number, restauranteId: number) {
    await this.findOne(listaId, restauranteId);
    const itens = await this.prisma.listaItemRef.findMany({
      where: { listaId },
      include: { item: { select: { nome: true, unidadeMedida: true } } },
      orderBy: { item: { nome: 'asc' } },
    });
    const escapeCsv = (value: string | number) => {
      const text = String(value).replace(/\r?\n/g, '\r\n');
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const header = 'nome,unidade,quantidade_atual,quantidade_minima';
    const rows = itens.map((i) => [
      escapeCsv(i.item.nome),
      escapeCsv(i.item.unidadeMedida),
      escapeCsv(i.quantidadeAtual),
      escapeCsv(i.quantidadeMinima),
    ].join(','));
    return { csv: [header, ...rows].join('\r\n') };
  }

  private parseCsv(texto: string) {
    const rows: string[][] = [];
    let row: string[] = [], value = '', quoted = false, afterQuote = false;
    for (let i = 0; i < texto.length; i++) {
      const char = texto[i];
      if (quoted) {
        if (char === '"' && texto[i + 1] === '"') { value += '"'; i++; }
        else if (char === '"') { quoted = false; afterQuote = true; }
        else value += char;
      } else if (afterQuote) {
        if (char === ',') { row.push(value); value = ''; afterQuote = false; }
        else if (char === '\n') { row.push(value); rows.push(row); row = []; value = ''; afterQuote = false; }
        else if (char === '\r' && texto[i + 1] === '\n') continue;
        else throw new BadRequestException('CSV inválido');
      } else if (char === '"') {
        if (value) throw new BadRequestException('CSV inválido');
        quoted = true;
      } else if (char === ',') { row.push(value); value = ''; }
      else if (char === '\n') { row.push(value.replace(/\r$/, '')); rows.push(row); row = []; value = ''; }
      else value += char;
    }
    if (quoted) throw new BadRequestException('CSV inválido');
    if (value || row.length || afterQuote) { row.push(value); rows.push(row); }
    return rows.filter((r) => r.some((v) => v !== ''));
  }

  private csvItems(texto: string) {
    const rows = this.parseCsv(texto);
    const header = rows.shift();
    const legacy = ['nome', 'unidade', 'quantidade_atual', 'quantidade_minima'];
    const modern = ['nome', 'unidade', 'quantidade_minima'];
    const isLegacy = JSON.stringify(header) === JSON.stringify(legacy);
    if (!isLegacy && JSON.stringify(header) !== JSON.stringify(modern)) throw new BadRequestException('Cabeçalho CSV inválido');
    if (!rows.length) throw new BadRequestException('CSV sem itens');
    const nomes = new Set<string>();
    return rows.map((row, index) => {
      if (row.length !== (isLegacy ? 4 : 3)) throw new BadRequestException(`Linha ${index + 2} inválida`);
      const [nomeRaw, unidadeRaw, atualRaw, minimoRaw] = isLegacy ? row : [row[0], row[1], '0', row[2]];
      const nome = nomeRaw.trim(), unidade = unidadeRaw.trim();
      const quantidadeAtual = Number(atualRaw), quantidadeMinima = Number(minimoRaw);
      if (!nome || !unidade || !atualRaw.trim() || !minimoRaw.trim() || !Number.isFinite(quantidadeAtual) || !Number.isFinite(quantidadeMinima) || quantidadeAtual < 0 || quantidadeMinima < 0 || nomes.has(nome.toLocaleLowerCase())) throw new BadRequestException(`Linha ${index + 2} inválida`);
      nomes.add(nome.toLocaleLowerCase());
      return { nome, unidade, quantidadeAtual, quantidadeMinima };
    });
  }

  private async importarCsv(tx: Prisma.TransactionClient, listaId: number, restauranteId: number, itens: Array<{ nome: string; unidade: string; quantidadeAtual: number; quantidadeMinima: number }>, modo: 'add' | 'replace') {
    if (modo === 'replace') {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`lista-csv:${listaId}`}, 0))`;
      await tx.listaItemRef.deleteMany({ where: { listaId } });
    }
    let adicionados = 0;
    for (const linha of itens) {
      const chaveItem = `${restauranteId}:${linha.nome.toLocaleLowerCase()}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${chaveItem}, 0))`;
      let item = await tx.item.findFirst({ where: { nome: { equals: linha.nome, mode: 'insensitive' }, restauranteId } });
      if (!item) item = await tx.item.create({ data: { nome: linha.nome, unidadeMedida: linha.unidade, restauranteId } });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${listaId}:${item.id}`}, 0))`;
      const existing = modo === 'add' && await tx.listaItemRef.findUnique({ where: { listaId_itemId: { listaId, itemId: item.id } } });
      if (existing) continue;
      await tx.listaItemRef.create({ data: { listaId, itemId: item.id, quantidadeAtual: linha.quantidadeAtual, quantidadeMinima: linha.quantidadeMinima } });
      adicionados++;
    }
    return { adicionados, ignorados: itens.length - adicionados, modo };
  }

  // Importar CSV legado (4 colunas) ou moderno (3 colunas).
  async importFromCsv(listaId: number, texto: string, restauranteId: number, modo: 'add' | 'replace' = 'add') {
    const itens = this.csvItems(texto);
    return this.prisma.$transaction(async (tx) => {
      const lista = await tx.lista.findFirst({ where: { id: listaId, restauranteId, deletado: false }, select: { id: true } });
      if (!lista) throw new NotFoundException('Lista não encontrada');
      return this.importarCsv(tx, listaId, restauranteId, itens, modo);
    });
  }

  async createFromCsv(nome: string, texto: string, restauranteId: number) {
    const nomeLista = nome.trim();
    if (!nomeLista) throw new BadRequestException('Nome da lista é obrigatório');
    const itens = this.csvItems(texto);
    return this.prisma.$transaction(async (tx) => {
      const lista = await tx.lista.create({ data: { nome: nomeLista, restauranteId } });
      const resultado = await this.importarCsv(tx, lista.id, restauranteId, itens, 'add');
      return { lista, ...resultado };
    });
  }

  // ── Lista Mãe ──────────────────────────────────────────────

  async getListaMae(listaId: number, restauranteId: number) {
    const lista = await this.prisma.lista.findFirst({
      where: { id: listaId, restauranteId, deletado: false },
      include: {
        restaurante: { select: { moduloCatalogoFornecedor: true } },
        area: { select: { id: true, nome: true } },
        itensRef: {
          where: { item: { restauranteId } },
          include: { item: { include: { fornecedor: { select: { id: true, nome: true, restauranteId: true } } } } },
          orderBy: { item: { nome: 'asc' } },
        },
      },
    });
    if (!lista) throw new NotFoundException('Lista não encontrada');

    const { restaurante, itensRef, ...dados } = lista;
    return {
      ...dados,
      itensRef: itensRef.map(({ item, ...ref }) => {
        const { fornecedor, ...produto } = item;
        if (fornecedor && (!restaurante.moduloCatalogoFornecedor || fornecedor.restauranteId !== restauranteId)) {
          // O vínculo continua operacional, mas não expõe os dados comerciais do fornecedor.
          return { ...ref, item: {
            ...produto, fornecedor: null, fornecedorId: null, vinculadoFornecedor: true,
            precoAtual: null, codigoFornecedor: null, marca: null, descricao: null,
          } };
        }
        return { ...ref, item: {
          ...produto, fornecedor: fornecedor ? { id: fornecedor.id, nome: fornecedor.nome } : null,
        } };
      }),
    };
  }

  async addItemByNome(
    listaId: number,
    nome: string,
    unidadeMedida: string,
    quantidadeAtual: number,
    quantidadeMinima: number,
    restauranteId: number,
  ) {
    await this.findOne(listaId, restauranteId);

    // Busca item existente (case-insensitive, mesmo restaurante)
    let item = await this.prisma.item.findFirst({
      where: { nome: { equals: nome, mode: 'insensitive' }, restauranteId },
    });

    // Cria item se não existir
    if (!item) {
      item = await this.prisma.item.create({
        data: { nome, unidadeMedida, restauranteId },
      });
    }

    // Verifica duplicata
    const existing = await this.prisma.listaItemRef.findUnique({
      where: { listaId_itemId: { listaId, itemId: item.id } },
    });
    if (existing) {
      throw new ConflictException('Item já está nesta lista');
    }

    return this.prisma.listaItemRef.create({
      data: { listaId, itemId: item.id, quantidadeAtual, quantidadeMinima },
      include: { item: true },
    });
  }

  async updateMaeItem(
    listaId: number,
    itemRefId: number,
    dto: UpdateMaeItemDto,
    restauranteId: number,
  ) {
    await this.findOne(listaId, restauranteId);

    const itemRef = await this.prisma.listaItemRef.findFirst({
      where: { id: itemRefId, listaId },
      include: { item: true },
    });
    if (!itemRef) throw new NotFoundException('Item não encontrado nesta lista');

    let itemId = itemRef.itemId;

    // Se o nome mudou, encontra ou cria o item de destino
    if (dto.nome && dto.nome !== itemRef.item.nome) {
      if (itemRef.item.fornecedorId != null) {
        throw new BadRequestException('Item vinculado a fornecedor: edite o nome no catálogo do fornecedor, não na lista.');
      }
      const unidade = dto.unidadeMedida ?? itemRef.item.unidadeMedida;
      let targetItem = await this.prisma.item.findFirst({
        where: {
          nome: { equals: dto.nome, mode: 'insensitive' }, restauranteId, fornecedorId: null, ativo: true,
          unidadeMedida: { equals: unidade, mode: 'insensitive' },
        },
      });
      if (!targetItem) {
        targetItem = await this.prisma.item.create({
          data: { nome: dto.nome, unidadeMedida: unidade, restauranteId },
        });
      }
      // Checa duplicata no destino (se trocar item)
      if (targetItem.id !== itemRef.itemId) {
        const dup = await this.prisma.listaItemRef.findUnique({
          where: { listaId_itemId: { listaId, itemId: targetItem.id } },
        });
        if (dup) throw new ConflictException('Já existe um item com este nome nesta lista');
        itemId = targetItem.id;
      }
    }

    const data: Record<string, unknown> = { itemId };
    if (dto.quantidadeMinima !== undefined) data.quantidadeMinima = dto.quantidadeMinima;
    if (dto.quantidadeAtual !== undefined) data.quantidadeAtual = dto.quantidadeAtual;
    if (dto.qtdFardo !== undefined) data.qtdFardo = dto.qtdFardo;

    return this.prisma.listaItemRef.update({
      where: { id: itemRefId },
      data,
      include: { item: true },
    });
  }

  async deleteMaeItem(listaId: number, itemRefId: number, restauranteId: number) {
    await this.findOne(listaId, restauranteId);

    const record = await this.prisma.listaItemRef.findFirst({
      where: { id: itemRefId, listaId },
    });
    if (!record) throw new NotFoundException('Item não encontrado nesta lista');

    return this.prisma.listaItemRef.delete({ where: { id: itemRefId } });
  }

  async bulkImportByName(listaId: number, nomes: string[], restauranteId: number) {
    await this.findOne(listaId, restauranteId);

    const cleanNome = (raw: string): string => {
      let s = raw.trim();
      // Remove padrões tipo "6x5kg", "12x1L"
      s = s.replace(/\d+x\d+\w*/gi, '').trim();
      // Remove conteúdo entre parênteses
      s = s.replace(/\([^)]*\)/g, '').trim();
      // Remove emojis comuns
      s = s.replace(/[\u{1F300}-\u{1FAFF}]/gu, '').trim();
      // Remove barras e caracteres especiais no início/fim
      s = s.replace(/^[/\\*•–—\-]+|[/\\*•–—\-]+$/g, '').trim();
      return s;
    };

    let items_criados = 0;
    let items_duplicados = 0;

    for (const raw of nomes) {
      const nome = cleanNome(raw);
      if (!nome) continue;

      try {
        await this.addItemByNome(listaId, nome, 'Un', 0, 0, restauranteId);
        items_criados++;
      } catch (err: any) {
        if (err instanceof ConflictException) {
          items_duplicados++;
        }
        // Ignora outros erros silenciosamente
      }
    }

    return { items_criados, items_duplicados };
  }

  private async transferItems(
    listaId: number,
    dto: CopyMoveItemsDto,
    restauranteId: number,
    mover: boolean,
  ) {
    if (!dto.listaDestinoId && !dto.nomeNovaLista) {
      throw new BadRequestException('Informe listaDestinoId ou nomeNovaLista');
    }
    if (dto.listaDestinoId === listaId) {
      throw new BadRequestException('A lista de destino deve ser diferente da origem');
    }
    if (new Set(dto.itemRefIds).size !== dto.itemRefIds.length) {
      throw new BadRequestException('IDs de itens devem ser únicos');
    }

    const itemRefIds = [...new Set(dto.itemRefIds)];
    const origemRefLockKeys = mover
      ? itemRefIds
          .map((refId) => BigInt(listaId) * BigInt(4_294_967_296) + BigInt(refId))
          .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      : [];

    return this.prisma.$transaction(async (tx) => {
      for (const lockKey of origemRefLockKeys) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;
      }

      const origem = await tx.lista.findFirst({
        where: { id: listaId, restauranteId, deletado: false },
      });
      if (!origem) throw new NotFoundException('Lista de origem não encontrada');

      let destino = dto.listaDestinoId
        ? await tx.lista.findFirst({
            where: { id: dto.listaDestinoId, restauranteId, deletado: false },
          })
        : null;
      if (dto.listaDestinoId && !destino) {
        throw new NotFoundException('Lista de destino não encontrada');
      }
      if (dto.nomeNovaLista) {
        if (dto.areaId) {
          const area = await tx.area.findFirst({ where: { id: dto.areaId, restauranteId } });
          if (!area) throw new NotFoundException('Área não encontrada');
        }
        destino = await tx.lista.create({
          data: { nome: dto.nomeNovaLista, restauranteId, areaId: dto.areaId ?? null },
        });
      }

      // Serializa com recebimento antes de capturar o saldo que será copiado ao destino.
      await tx.$queryRaw(Prisma.sql`
        SELECT id FROM lista_item_ref
        WHERE lista_id = ${listaId} AND id IN (${Prisma.join(itemRefIds)})
        ORDER BY id FOR UPDATE
      `);
      const refs = await tx.listaItemRef.findMany({
        where: { id: { in: itemRefIds }, listaId },
        include: { item: { select: { nome: true } } },
      });
      if (refs.length !== itemRefIds.length) {
        throw new NotFoundException('Item não encontrado na lista de origem');
      }
      refs.sort((a, b) => a.itemId - b.itemId);

      const itens_ignorados_lista: string[] = [];
      const refsMovidos: number[] = [];
      for (const ref of refs) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${destino!.id}::int, ${ref.itemId}::int)`;
        const existente = await tx.listaItemRef.findUnique({
          where: { listaId_itemId: { listaId: destino!.id, itemId: ref.itemId } },
        });
        if (existente) {
          itens_ignorados_lista.push(ref.item.nome);
          continue;
        }
        await tx.listaItemRef.create({
          data: {
            listaId: destino!.id,
            itemId: ref.itemId,
            quantidadeAtual: ref.quantidadeAtual,
            quantidadeMinima: ref.quantidadeMinima,
            usaThreshold: ref.usaThreshold,
            qtdFardo: ref.qtdFardo,
          },
        });
        refsMovidos.push(ref.id);
      }
      if (mover && refsMovidos.length) {
        await tx.listaItemRef.deleteMany({
          where: { id: { in: refsMovidos }, listaId },
        });
      }

      const itens_movidos = refsMovidos.length;
      const itens_ignorados = itens_ignorados_lista.length;
      const verbo = mover ? 'movido(s)' : 'copiado(s)';
      const message = `${itens_movidos} item(ns) ${verbo} com sucesso${
        itens_ignorados ? `. ${itens_ignorados} item(ns) ignorado(s) por já existirem` : ''
      }`;
      return {
        message,
        [mover ? 'itens_movidos' : 'itens_copiados']: itens_movidos,
        itens_ignorados,
        itens_ignorados_lista,
        lista_destino_id: destino!.id,
        lista_destino_nome: destino!.nome,
      };
    });
  }

  async copyItems(listaId: number, dto: CopyMoveItemsDto, restauranteId: number) {
    return this.transferItems(listaId, dto, restauranteId, false);
  }

  async moveItems(listaId: number, dto: CopyMoveItemsDto, restauranteId: number) {
    return this.transferItems(listaId, dto, restauranteId, true);
  }

  async concluirContagem(
    listaId: number,
    restauranteId: number,
    usuarioId: number,
    dto: AtualizarEstoqueDto,
  ) {
    const ids = dto.itens.map((item) => item.itemRefId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Item repetido na contagem');

    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${listaId}::int, ${usuarioId}::int)`;
      const atribuicao = await tx.listaColaborador.findFirst({ where: { listaId, usuarioId, lista: { restauranteId, deletado: false } } });
      if (!atribuicao) throw new NotFoundException('Colaborador não está atribuído a esta lista');
      const existente = await tx.submissao.findFirst({
        where: { listaId, usuarioId, restauranteId, status: { in: [StatusSubmissao.PENDENTE, StatusSubmissao.CONCLUIDO_SEM_COMPRA] } },
        include: { comprovanteSemCompra: true, pedidos: true },
      });
      if (existente?.status === StatusSubmissao.CONCLUIDO_SEM_COMPRA) return existente;
      if (existente) throw new ConflictException('Já existe uma submissão pendente desta lista');

      const refs = await tx.listaItemRef.findMany({ where: { listaId }, include: { item: true } });
      if (ids.some((id) => !refs.some((ref: any) => ref.id === id))) throw new NotFoundException('Um ou mais itens não pertencem à lista informada');
      const porId = new Map(dto.itens.map((item) => [item.itemRefId, item.quantidadeAtual]));
      const snapshot = refs.map((ref: any) => ({ itemRefId: ref.id, itemId: ref.itemId, nome: ref.item.nome, unidade: ref.item.unidadeMedida, quantidadeAtual: porId.get(ref.id) ?? ref.quantidadeAtual, quantidadeMinima: ref.quantidadeMinima, usaThreshold: ref.usaThreshold, qtdFardo: ref.qtdFardo }));
      const exigeCompra = snapshot.some((ref: any) => ref.quantidadeAtual < ref.quantidadeMinima && (ref.usaThreshold === true && ref.qtdFardo && ref.qtdFardo > 0 ? ref.qtdFardo : Math.max(0, ref.quantidadeMinima - ref.quantidadeAtual)) > 0);
      if (exigeCompra) throw new UnprocessableEntityException('A contagem exige reposição');
      for (const item of dto.itens) await tx.listaItemRef.update({ where: { id: item.itemRefId }, data: { quantidadeAtual: item.quantidadeAtual } });

      const criada = await tx.submissao.create({
        data: { listaId, usuarioId, restauranteId, status: StatusSubmissao.CONCLUIDO_SEM_COMPRA, comprovanteSemCompra: { create: { restauranteId, usuarioId, snapshot: { status: StatusSubmissao.CONCLUIDO_SEM_COMPRA, itens: snapshot } } } },
        include: { comprovanteSemCompra: true, pedidos: true },
      });
      await tx.appLog.create({ data: { restauranteId, usuarioId, acao: 'CONTAGEM_CONCLUIDA_SEM_COMPRA', entidade: 'Submissao', entidadeId: criada.id, detalhes: { listaId, comprovanteId: criada.comprovanteSemCompra?.id } } });
      return criada;
    });
  }

  // Tarefa 1.3 — Submeter lista (colaborador)
  async submeterLista(
    listaId: number,
    restauranteId: number,
    usuarioId: number,
  ) {
    await this.validarAtribuicaoColaborador(listaId, usuarioId, restauranteId);
    const contagemInicial = await this.prisma.listaItemRef.findMany({ where: { listaId }, include: { item: true } });
    const precisaCompraInicial = contagemInicial.some((ref: any) => ref.quantidadeAtual < ref.quantidadeMinima && (ref.usaThreshold === true && ref.qtdFardo && ref.qtdFardo > 0 ? ref.qtdFardo : Math.max(0, ref.quantidadeMinima - ref.quantidadeAtual)) > 0);
    if (!precisaCompraInicial) return this.concluirContagem(listaId, restauranteId, usuarioId, { itens: contagemInicial.map((ref: any) => ({ itemRefId: ref.id, quantidadeAtual: ref.quantidadeAtual })) });

    let destinatariosPush: { usuarioId: number; submissaoId: number }[] = [];
    const submissao = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${listaId}::int, ${usuarioId}::int)`;
      const existente = await tx.submissao.findFirst({
        where: { listaId, usuarioId, restauranteId, status: { in: [StatusSubmissao.PENDENTE, StatusSubmissao.CONCLUIDO_SEM_COMPRA] } },
        include: { comprovanteSemCompra: true, pedidos: { include: { item: true } } },
      });
      if (existente?.status === StatusSubmissao.CONCLUIDO_SEM_COMPRA) return existente;
      if (existente) throw new ConflictException('Já existe uma submissão pendente desta lista');
      const itensRef = await tx.listaItemRef.findMany({ where: { listaId }, include: { item: true } });
      const itensSolicitados = itensRef.map((ref: any) => {
        if (ref.quantidadeAtual >= ref.quantidadeMinima) return null;
        return { itemId: ref.itemId, qtdSolicitada: ref.usaThreshold === true && ref.qtdFardo && ref.qtdFardo > 0 ? ref.qtdFardo : Math.max(0, ref.quantidadeMinima - ref.quantidadeAtual) };
      }).filter((i: any): i is { itemId: number; qtdSolicitada: number } => i !== null && i.qtdSolicitada > 0);
      if (itensSolicitados.length === 0) {
        const snapshot = itensRef.map((ref: any) => ({ itemRefId: ref.id, itemId: ref.itemId, nome: ref.item.nome, unidade: ref.item.unidadeMedida, quantidadeAtual: ref.quantidadeAtual, quantidadeMinima: ref.quantidadeMinima, usaThreshold: ref.usaThreshold, qtdFardo: ref.qtdFardo }));
        const concluida = await tx.submissao.create({
          data: { listaId, usuarioId, restauranteId, status: StatusSubmissao.CONCLUIDO_SEM_COMPRA, comprovanteSemCompra: { create: { restauranteId, usuarioId, snapshot: { status: StatusSubmissao.CONCLUIDO_SEM_COMPRA, itens: snapshot } } } },
          include: { comprovanteSemCompra: true, pedidos: true },
        });
        await tx.appLog.create({ data: { restauranteId, usuarioId, acao: 'CONTAGEM_CONCLUIDA_SEM_COMPRA', entidade: 'Submissao', entidadeId: concluida.id, detalhes: { listaId, comprovanteId: concluida.comprovanteSemCompra?.id } } });
        return concluida;
      }
      const criada = await tx.submissao.create({
        data: {
          listaId,
          usuarioId,
          restauranteId,
          status: StatusSubmissao.PENDENTE,
          pedidos: {
            create: itensSolicitados.map((i) => ({
              itemId: i.itemId,
              qtdSolicitada: i.qtdSolicitada,
            })),
          },
        },
        include: {
          pedidos: {
            include: { item: true },
          },
        },
      });
      destinatariosPush = (await this.notificacoes.notificarSubmissaoPendenteNaTransacao(tx, restauranteId, criada.id)) ?? [];
      return criada;
    });

    await this.notificacoes.dispararSubmissaoPendente(destinatariosPush);
    await registrarSubmissaoEmLoteConsolidado(this.prisma, {
      submissaoId: submissao.id,
      listaId,
      restauranteId,
    });

    return submissao;
  }
}
