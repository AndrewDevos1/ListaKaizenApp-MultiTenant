import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, TenantId } from '../../common/decorators';
import { RolesGuard, TenantGuard } from '../../common/guards';
import { SuperAdminTenantGuard } from '../almoxarifado/super-admin-tenant.guard';
import { CreatePOPTemplateDto } from './dto/create-pop-template.dto';
import { UpdatePOPTemplateDto } from './dto/update-pop-template.dto';
import { AddPassoDto } from './dto/add-passo.dto';
import { IniciarExecucaoDto } from './dto/iniciar-execucao.dto';
import { MarcarPassoDto } from './dto/marcar-passo.dto';
import { POPService } from './pop.service';
import { UpdatePOPListaExecucaoItemDto } from './dto/update-pop-list-execution-item.dto';
import { AlterarColaboradorPOPListaDto, CreatePOPCategoriaDto, CreatePOPListaDto, ReorderPOPListaDto, UpdatePOPListaDto } from './dto/pop-list.dto';

// ─── Admin Controller ────────────────────────────────────────────────────────

@ApiTags('Admin — POP')
@Controller('v1/admin/pop')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, SuperAdminTenantGuard)
@Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
@ApiBearerAuth()
export class AdminPOPController {
  constructor(private readonly service: POPService) {}

  @Get('templates')
  @ApiOperation({ summary: 'Listar templates POP ativos' })
  findAllTemplates(@TenantId() restauranteId: number) {
    return this.service.findAllTemplates(restauranteId);
  }

  @Get('templates/:id')
  @ApiOperation({ summary: 'Detalhe de um template POP' })
  findOneTemplate(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
  ) {
    return this.service.findOneTemplate(id, restauranteId);
  }

  @Post('templates')
  @ApiOperation({ summary: 'Criar template POP com passos' })
  createTemplate(
    @TenantId() restauranteId: number,
    @Body() dto: CreatePOPTemplateDto,
  ) {
    return this.service.createTemplate(restauranteId, dto);
  }

  @Put('templates/:id')
  @ApiOperation({ summary: 'Atualizar template POP' })
  updateTemplate(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @Body() dto: UpdatePOPTemplateDto,
  ) {
    return this.service.updateTemplate(id, restauranteId, dto);
  }

  @Post('templates/:id/passos')
  @ApiOperation({ summary: 'Adicionar passo ao template POP' })
  addPasso(
    @Param('id', ParseIntPipe) templateId: number,
    @TenantId() restauranteId: number,
    @Body() dto: AddPassoDto,
  ) {
    return this.service.addPasso(templateId, restauranteId, dto);
  }

  @Delete('passos/:passoId')
  @ApiOperation({ summary: 'Remover passo do template POP' })
  deletePasso(
    @Param('passoId', ParseIntPipe) passoId: number,
    @TenantId() restauranteId: number,
  ) {
    return this.service.deletePasso(passoId, restauranteId);
  }

  @Post('categorias')
  createCategoria(@TenantId() restauranteId: number, @Body() dto: CreatePOPCategoriaDto) { return this.service.createCategoria(restauranteId, dto); }

  @Get('categorias')
  listCategorias(@TenantId() restauranteId: number) { return this.service.listCategorias(restauranteId); }

  @Post('listas')
  createLista(@TenantId() restauranteId: number, @Body() dto: CreatePOPListaDto) { return this.service.createLista(restauranteId, dto); }

  @Get('listas')
  listListas(@TenantId() restauranteId: number) { return this.service.listListas(restauranteId); }

  @Get('listas/excluidas')
  listListasExcluidas(@TenantId() restauranteId: number) { return this.service.listListasExcluidas(restauranteId); }

  @Get('listas/:id')
  getLista(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number) { return this.service.getLista(id, restauranteId); }

  @Put('listas/:id')
  updateLista(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number, @Body() dto: UpdatePOPListaDto) { return this.service.updateLista(id, restauranteId, dto); }

  @Put('listas/:id/reordenar')
  reorderLista(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number, @Body() dto: ReorderPOPListaDto) { return this.service.reorderLista(id, restauranteId, dto); }

  @Post('listas/:id/colaboradores')
  addColaborador(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number, @Body() dto: AlterarColaboradorPOPListaDto) { return this.service.addColaborador(id, restauranteId, dto); }

  @Delete('listas/:id/colaboradores/:usuarioId')
  removeColaborador(@Param('id', ParseIntPipe) id: number, @Param('usuarioId', ParseIntPipe) usuarioId: number, @TenantId() restauranteId: number) { return this.service.removeColaborador(id, restauranteId, { usuarioId }); }

  @Delete('listas/:id')
  deleteLista(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number) { return this.service.deleteLista(id, restauranteId); }

  @Post('listas/:id/restore')
  @HttpCode(200)
  restoreLista(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number) { return this.service.restoreLista(id, restauranteId); }

  @Get('execucoes')
  @ApiOperation({ summary: 'Listar todas as execuções POP do restaurante' })
  findAllExecucoes(@TenantId() restauranteId: number) {
    return this.service.findAllExecucoesAdmin(restauranteId);
  }

  @Get('execucoes-listas')
  findAllListaExecucoes(@TenantId() restauranteId: number) { return this.service.findAllListaExecucoesAdmin(restauranteId); }

  @Get('execucoes-listas/:id')
  findListaExecucao(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number) { return this.service.findListaExecucaoAdmin(id, restauranteId); }

  @Post('execucoes-listas/:id/revisar')
  @HttpCode(200)
  reviewListaExecucao(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number, @CurrentUser('id') adminId: number, @Body('observacao') observacao?: string) { return this.service.reviewListaExecucao(id, restauranteId, adminId, observacao); }

  @Post('execucoes-listas/:id/arquivar')
  @HttpCode(200)
  archiveListaExecucao(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number, @CurrentUser('id') adminId: number) { return this.service.archiveListaExecucao(id, restauranteId, adminId); }

  @Post('execucoes-listas/:id/desarquivar')
  @HttpCode(200)
  unarchiveListaExecucao(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number, @CurrentUser('id') adminId: number) { return this.service.unarchiveListaExecucao(id, restauranteId, adminId); }
}

// ─── Colaborador Controller ──────────────────────────────────────────────────

@ApiTags('Colaborador — POP')
@Controller('v1/collaborator/pop')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, SuperAdminTenantGuard)
@Roles('COLLABORATOR' as any, 'ADMIN' as any, 'SUPER_ADMIN' as any)
@ApiBearerAuth()
export class CollaboratorPOPController {
  constructor(private readonly service: POPService) {}

  @Get('templates')
  @ApiOperation({ summary: 'Listar templates POP disponíveis' })
  findAllTemplates(@TenantId() restauranteId: number) {
    return this.service.findAllTemplates(restauranteId);
  }

  @Get('templates/:id')
  @ApiOperation({ summary: 'Detalhe de um template POP' })
  findOneTemplate(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
  ) {
    return this.service.findOneTemplate(id, restauranteId);
  }

  @Get('listas')
  listListas(@TenantId() restauranteId: number, @CurrentUser('id') userId: number) { return this.service.listListasColaborador(restauranteId, userId); }

  @Get('listas/:id')
  getLista(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number, @CurrentUser('id') userId: number) {
    return this.service.getListaColaborador(id, restauranteId, userId);
  }

  @Post('execucoes')
  @ApiOperation({ summary: 'Iniciar execução de um template POP' })
  iniciarExecucao(
    @TenantId() restauranteId: number,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') role: string,
    @Body() dto: IniciarExecucaoDto,
  ) {
    this.requireCollaborator(role);
    return this.service.iniciarExecucao(userId, restauranteId, dto);
  }

  @Get('execucoes')
  @ApiOperation({ summary: 'Listar minhas execuções POP' })
  findAllExecucoes(
    @TenantId() restauranteId: number,
    @CurrentUser('id') userId: number,
  ) {
    return this.service.findAllExecucoesColaborador(userId, restauranteId);
  }

  @Get('execucoes/:id')
  @ApiOperation({ summary: 'Detalhe de uma execução POP com itens' })
  findOneExecucao(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') role: string,
  ) {
    return this.service.findOneExecucao(id, restauranteId, userId, role);
  }

  @Put('execucoes/:id/passos/:passoId/marcar')
  @ApiOperation({ summary: 'Marcar/desmarcar passo de uma execução' })
  marcarPasso(
    @Param('id', ParseIntPipe) execucaoId: number,
    @Param('passoId', ParseIntPipe) passoId: number,
    @TenantId() restauranteId: number,
    @CurrentUser('id') usuarioId: number,
    @CurrentUser('role') role: string,
    @Body() dto: MarcarPassoDto,
  ) {
    this.requireCollaborator(role);
    return this.service.marcarPasso(execucaoId, passoId, restauranteId, usuarioId, role, dto);
  }

  @Put('execucoes/:id/concluir')
  @ApiOperation({ summary: 'Concluir execução POP' })
  concluirExecucao(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') role: string,
  ) {
    this.requireCollaborator(role);
    return this.service.concluirExecucao(id, userId, restauranteId);
  }

  @Put('execucoes/:id/cancelar')
  @ApiOperation({ summary: 'Cancelar execução POP' })
  cancelarExecucao(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') role: string,
  ) {
    this.requireCollaborator(role);
    return this.service.cancelarExecucao(id, userId, restauranteId);
  }

  @Post('listas/:listaId/execucoes')
  iniciarExecucaoLista(@Param('listaId', ParseIntPipe) listaId: number, @TenantId() restauranteId: number, @CurrentUser('id') userId: number, @CurrentUser('role') role: string) { this.requireCollaborator(role); return this.service.iniciarExecucaoLista(listaId, userId, restauranteId); }

  @Get('listas/execucoes/:id')
  getExecucaoLista(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number, @CurrentUser('id') userId: number, @CurrentUser('role') role: string) { this.requireCollaborator(role); return this.service.findListaExecucao(id, userId, restauranteId); }

  @Put('listas/execucoes/:id/itens/:itemId')
  atualizarItemLista(@Param('id', ParseIntPipe) id: number, @Param('itemId', ParseIntPipe) itemId: number, @TenantId() restauranteId: number, @CurrentUser('id') userId: number, @CurrentUser('role') role: string, @Body() dto: UpdatePOPListaExecucaoItemDto) { this.requireCollaborator(role); return this.service.atualizarItemLista(id, itemId, userId, restauranteId, dto); }

  @Put('listas/execucoes/:id/concluir')
  concluirExecucaoLista(@Param('id', ParseIntPipe) id: number, @TenantId() restauranteId: number, @CurrentUser('id') userId: number, @CurrentUser('role') role: string) { this.requireCollaborator(role); return this.service.concluirExecucaoLista(id, userId, restauranteId); }

  private requireCollaborator(role: string) {
    if (role !== 'COLLABORATOR') throw new ForbiddenException('Apenas colaboradores podem alterar execuções POP');
  }
}
