import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ListasService } from './listas.service';
import { CreateListaDto } from './dto/create-lista.dto';
import { UpdateListaDto } from './dto/update-lista.dto';
import { AddColaboradorDto } from './dto/add-colaborador.dto';
import { AddItemRefDto } from './dto/add-item-ref.dto';
import { AtualizarEstoqueDto } from './dto/atualizar-estoque.dto';
import { UpdateItemRefDto } from './dto/update-item-ref.dto';
import { AssignColaboradoresDto } from './dto/assign-colaboradores.dto';
import { CreateListaFromCsvDto, ImportCsvDto } from './dto/import-csv.dto';
import { CurrentUser, Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { AddItemByNomeDto } from './dto/add-item-by-nome.dto';
import { UpdateMaeItemDto } from './dto/update-mae-item.dto';
import { BulkImportNamesDto } from './dto/bulk-import-names.dto';
import { CopyMoveItemsDto } from './dto/copy-move-items.dto';
import { CreateGrupoListaDto } from './dto/create-grupo-lista.dto';
import { UpdateGrupoListaDto } from './dto/update-grupo-lista.dto';
import { VincularListaGrupoDto } from './dto/vincular-lista-grupo.dto';
import { VincularSublistaDto } from './dto/vincular-sublista.dto';
import { AtualizarListaPaiDto } from './dto/atualizar-lista-pai.dto';
import { AdicionarCatalogoListaDto, CriarListaComCatalogoDto } from './dto/catalogo-lista.dto';

@ApiTags('Listas')
@Controller('v1/listas')
@Modulo('moduloFuncionarios')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@ApiBearerAuth()
export class ListasController {
  constructor(private listasService: ListasService) {}

  @Post()
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Criar lista' })
  create(@Body() dto: CreateListaDto, @TenantId() restauranteId: number) {
    return this.listasService.create(dto, restauranteId);
  }

  @Post('com-catalogo')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Criar lista e vincular seleção do catálogo atomicamente' })
  criarComCatalogo(
    @Body() dto: CriarListaComCatalogoDto,
    @TenantId() restauranteId: number,
    @CurrentUser('id') usuarioId: number,
  ) {
    return this.listasService.criarComCatalogo(dto, restauranteId, usuarioId);
  }

  @Get()
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Listar todas as listas do restaurante' })
  findAll(@TenantId() restauranteId: number) {
    return this.listasService.findAll(restauranteId);
  }

  @Get('deletadas')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Listar listas deletadas (lixeira)' })
  findAllDeleted(@TenantId() restauranteId: number) {
    return this.listasService.findAllDeleted(restauranteId);
  }

  @Post(':id/restaurar')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Restaurar lista da lixeira' })
  restore(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.restore(id, restauranteId);
  }

  @Delete(':id/permanente')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Deletar lista permanentemente' })
  permanentDelete(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.permanentDelete(id, restauranteId);
  }

  @Post('batch-permanente')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Deletar múltiplas listas permanentemente (da lixeira)' })
  batchPermanentDelete(
    @Body() body: { ids: number[] },
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.permanentDeleteBatch(body.ids, restauranteId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhes da lista' })
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') role: string,
  ) {
    if (role === 'COLLABORATOR') {
      return this.listasService.findOneForColaborador(id, restauranteId, userId);
    }
    return this.listasService.findOne(id, restauranteId);
  }

  @Put(':id')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Atualizar lista' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateListaDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.update(id, dto, restauranteId);
  }

  @Put(':id/lista-pai')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Trocar ou remover a lista mãe atomicamente' })
  atualizarListaPai(
    @Param('id', ParseIntPipe) listaId: number,
    @Body() dto: AtualizarListaPaiDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.atualizarListaPai(
      listaId,
      dto.listaPaiId,
      restauranteId,
    );
  }

  @Post(':id/sublistas')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Vincular sublista à lista mãe' })
  vincularSublista(
    @Param('id', ParseIntPipe) listaPaiId: number,
    @Body() dto: VincularSublistaDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.vincularSublista(listaPaiId, dto.sublistaId, restauranteId);
  }

  @Delete(':id/sublistas/:sublistaId')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Desvincular sublista da lista mãe' })
  desvincularSublista(
    @Param('id', ParseIntPipe) listaPaiId: number,
    @Param('sublistaId', ParseIntPipe) sublistaId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.desvincularSublista(listaPaiId, sublistaId, restauranteId);
  }

  @Delete(':id')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Deletar lista (soft delete)' })
  remove(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.remove(id, restauranteId);
  }

  // Colaboradores
  @Post(':id/colaboradores')
  @UseGuards(ModuloGuard)
  @Modulo('moduloFuncionarios')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Adicionar colaborador à lista' })
  addColaborador(
    @Param('id', ParseIntPipe) listaId: number,
    @Body() dto: AddColaboradorDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.addColaborador(
      listaId,
      dto.usuarioId,
      restauranteId,
    );
  }

  @Delete(':id/colaboradores/:userId')
  @UseGuards(ModuloGuard)
  @Modulo('moduloFuncionarios')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Remover colaborador da lista' })
  removeColaborador(
    @Param('id', ParseIntPipe) listaId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.removeColaborador(listaId, userId, restauranteId);
  }

  // Items
  @Post(':id/itens')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Adicionar item à lista' })
  addItemRef(
    @Param('id', ParseIntPipe) listaId: number,
    @Body() dto: AddItemRefDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.addItemRef(
      listaId,
      dto.itemId,
      dto.quantidadeMinima || 0,
      restauranteId,
    );
  }

  @Post(':id/itens-catalogo')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Adicionar itens exatos selecionados do catálogo' })
  adicionarCatalogo(
    @Param('id', ParseIntPipe) listaId: number,
    @Body() dto: AdicionarCatalogoListaDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.adicionarCatalogo(listaId, dto.itens, restauranteId);
  }

  @Delete(':id/itens/:itemId')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Remover item da lista' })
  removeItemRef(
    @Param('id', ParseIntPipe) listaId: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.removeItemRef(listaId, itemId, restauranteId);
  }

  @Get(':id/itens')
  @ApiOperation({ summary: 'Listar itens da lista' })
  getListaItens(
    @Param('id', ParseIntPipe) listaId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.getListaItens(listaId, restauranteId);
  }

  @Put(':listaId/itens/:itemRefId')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Atualizar configuração de item na lista (threshold, fardo, mínimo)' })
  updateItemRef(
    @Param('listaId') listaId: string,
    @Param('itemRefId') itemRefId: string,
    @Body() dto: UpdateItemRefDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.updateItemRef(
      parseInt(listaId),
      parseInt(itemRefId),
      dto,
      restauranteId,
    );
  }

  @Post(':id/assign')
  @UseGuards(ModuloGuard)
  @Modulo('moduloFuncionarios')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Substituir todos os colaboradores da lista' })
  assign(
    @Param('id', ParseIntPipe) listaId: number,
    @Body() dto: AssignColaboradoresDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.assign(listaId, dto.colaboradorIds, restauranteId);
  }

  @Get(':id/export-csv')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Exportar itens da lista como CSV' })
  exportCsv(
    @Param('id', ParseIntPipe) listaId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.exportCsv(listaId, restauranteId);
  }

  @Post('import-csv')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Criar lista a partir de CSV' })
  createFromCsv(@Body() dto: CreateListaFromCsvDto, @TenantId() restauranteId: number) {
    return this.listasService.createFromCsv(dto.nome, dto.texto, restauranteId);
  }

  @Post(':id/import-csv')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Importar itens para a lista via CSV' })
  importCsv(
    @Param('id', ParseIntPipe) listaId: number,
    @Body() dto: ImportCsvDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.importFromCsv(listaId, dto.texto, restauranteId, dto.modo);
  }

  // ── Lista Mãe ──────────────────────────────────────────────

  @Get(':id/lista-mae')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Dados completos da lista mãe (catálogo de itens)' })
  getListaMae(
    @Param('id', ParseIntPipe) listaId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.getListaMae(listaId, restauranteId);
  }

  @Post(':id/mae-itens')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Adicionar item à lista mãe pelo nome' })
  addItemByNome(
    @Param('id', ParseIntPipe) listaId: number,
    @Body() dto: AddItemByNomeDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.addItemByNome(
      listaId,
      dto.nome,
      dto.unidadeMedida,
      dto.quantidadeAtual ?? 0,
      dto.quantidadeMinima ?? 0,
      restauranteId,
    );
  }

  @Put(':id/mae-itens/:itemRefId')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Atualizar item da lista mãe (nome, unidade, qtds, fardo)' })
  updateMaeItem(
    @Param('id', ParseIntPipe) listaId: number,
    @Param('itemRefId', ParseIntPipe) itemRefId: number,
    @Body() dto: UpdateMaeItemDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.updateMaeItem(listaId, itemRefId, dto, restauranteId);
  }

  @Delete(':id/mae-itens/:itemRefId')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Remover item da lista mãe pelo itemRefId' })
  deleteMaeItem(
    @Param('id', ParseIntPipe) listaId: number,
    @Param('itemRefId', ParseIntPipe) itemRefId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.deleteMaeItem(listaId, itemRefId, restauranteId);
  }

  @Post(':id/items-import')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Importar itens em lote pelo nome (um por linha)' })
  bulkImportByName(
    @Param('id', ParseIntPipe) listaId: number,
    @Body() dto: BulkImportNamesDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.bulkImportByName(listaId, dto.nomes, restauranteId);
  }

  @Post(':id/itens/copiar')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Copiar itens para outra lista' })
  copyItems(
    @Param('id', ParseIntPipe) listaId: number,
    @Body() dto: CopyMoveItemsDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.copyItems(listaId, dto, restauranteId);
  }

  @Post(':id/itens/mover')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Mover itens para outra lista' })
  moveItems(
    @Param('id', ParseIntPipe) listaId: number,
    @Body() dto: CopyMoveItemsDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.moveItems(listaId, dto, restauranteId);
  }

}

@ApiTags('Admin — Grupos de Listas')
@Controller('v1/admin/grupos-listas')
@Modulo('moduloFuncionarios')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@ApiBearerAuth()
export class AdminGruposListasController {
  constructor(private listasService: ListasService) {}

  @Get()
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Listar grupos de listas do restaurante' })
  findAll(@TenantId() restauranteId: number) {
    return this.listasService.findAllGrupos(restauranteId);
  }

  @Post()
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Criar grupo e vincular listas' })
  create(
    @Body() dto: CreateGrupoListaDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.createGrupo(
      dto.nomeGrupo,
      dto.listaIds ?? [],
      restauranteId,
    );
  }

  @Put(':id')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Renomear grupo de listas' })
  update(
    @Param('id', ParseIntPipe) grupoId: number,
    @Body() dto: UpdateGrupoListaDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.renomearGrupo(
      grupoId,
      dto.nomeGrupo,
      restauranteId,
    );
  }

  @Delete(':id')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Deletar grupo e desvincular listas' })
  remove(
    @Param('id', ParseIntPipe) grupoId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.deletarGrupo(grupoId, restauranteId);
  }

  @Post(':id/listas')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Vincular lista ao grupo' })
  addLista(
    @Param('id', ParseIntPipe) grupoId: number,
    @Body() dto: VincularListaGrupoDto,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.adicionarListaAoGrupo(
      grupoId,
      dto.listaId,
      restauranteId,
    );
  }

  @Delete(':id/listas/:listaId')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Desvincular lista do grupo' })
  removeLista(
    @Param('id', ParseIntPipe) grupoId: number,
    @Param('listaId', ParseIntPipe) listaId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.removerListaDoGrupo(
      grupoId,
      listaId,
      restauranteId,
    );
  }
}

@ApiTags('Colaborador')
@Controller('v1/collaborator')
@Modulo('moduloFuncionarios')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@ApiBearerAuth()
export class CollaboratorListasController {
  constructor(private listasService: ListasService) {}

  @Get('minhas-listas')
  @ApiOperation({ summary: 'Listas atribuídas ao colaborador logado' })
  getMinhasListas(
    @CurrentUser('id') userId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.listasService.getMinhasListas(userId, restauranteId);
  }

  @Put('listas/:id/estoque')
  @ApiOperation({ summary: 'Atualizar quantidades de estoque da lista' })
  atualizarEstoque(
    @Param('id', ParseIntPipe) listaId: number,
    @TenantId() restauranteId: number,
    @Body() dto: AtualizarEstoqueDto,
    @CurrentUser('id') userId: number,
  ) {
    return this.listasService.atualizarEstoque(
      listaId,
      restauranteId,
      dto,
      userId,
    );
  }

  @Post('listas/:id/concluir-contagem')
  @ApiOperation({ summary: 'Concluir contagem sem compra quando não há reposição' })
  concluirContagem(
    @Param('id', ParseIntPipe) listaId: number,
    @TenantId() restauranteId: number,
    @Body() dto: AtualizarEstoqueDto,
    @CurrentUser('id') userId: number,
  ) {
    return this.listasService.concluirContagem(listaId, restauranteId, userId, dto);
  }

  @Post('listas/:id/submeter')
  @ApiOperation({ summary: 'Submeter lista para aprovação do admin' })
  submeterLista(
    @Param('id', ParseIntPipe) listaId: number,
    @TenantId() restauranteId: number,
    @CurrentUser('id') userId: number,
  ) {
    return this.listasService.submeterLista(listaId, restauranteId, userId);
  }
}
