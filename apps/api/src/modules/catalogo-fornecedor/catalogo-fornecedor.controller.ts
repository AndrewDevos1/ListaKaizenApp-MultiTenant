import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { CatalogoFornecedorService } from './catalogo-fornecedor.service';
import { SuperAdminTenantGuard } from '../almoxarifado/super-admin-tenant.guard';
import {
  ConfirmarCatalogoDto, CreateCatalogoItemDto, ListarCatalogoQueryDto, PreviewCatalogoDto, UpdateCatalogoItemDto,
} from './dto/catalogo.dto';

@ApiTags('Catálogo do fornecedor')
@Controller('v1/admin/fornecedores/:fornecedorId/itens')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, SuperAdminTenantGuard, ModuloGuard)
@Modulo('moduloCatalogoFornecedor')
@ApiBearerAuth()
export class CatalogoFornecedorController {
  constructor(private readonly service: CatalogoFornecedorService) {}

  @Get()
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Listar/buscar itens do fornecedor (q, ativo)' })
  listar(@Param('fornecedorId', ParseIntPipe) fornecedorId: number, @TenantId() rid: number, @Query() q: ListarCatalogoQueryDto) {
    return this.service.listar(fornecedorId, rid, { q: q.q, ativo: q.ativo });
  }

  @Post()
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Criar item do fornecedor' })
  criar(
    @Param('fornecedorId', ParseIntPipe) fornecedorId: number, @TenantId() rid: number, @Body() dto: CreateCatalogoItemDto,
    @CurrentUser('id') autorId: number, @CurrentUser('nome') autorNome: string,
  ) {
    return this.service.criar(fornecedorId, dto, rid, { id: autorId, nome: autorNome ?? 'Usuário' });
  }

  @Post('importacao/preview')
  @HttpCode(200)
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Pré-visualizar importação CSV/texto (não grava itens)' })
  preview(
    @Param('fornecedorId', ParseIntPipe) fornecedorId: number, @TenantId() rid: number,
    @CurrentUser('id') usuarioId: number, @Body() dto: PreviewCatalogoDto,
  ) {
    return this.service.preview(fornecedorId, dto, rid, usuarioId);
  }

  @Post('importacao/confirmar')
  @HttpCode(200)
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Confirmar importação (idempotente por token)' })
  confirmar(
    @Param('fornecedorId', ParseIntPipe) fornecedorId: number, @TenantId() rid: number, @Body() dto: ConfirmarCatalogoDto,
    @CurrentUser('id') autorId: number, @CurrentUser('nome') autorNome: string,
  ) {
    return this.service.confirmar(fornecedorId, dto.token, rid, { id: autorId, nome: autorNome ?? 'Usuário' });
  }

  @Put(':id')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Atualizar item do fornecedor' })
  atualizar(
    @Param('fornecedorId', ParseIntPipe) fornecedorId: number, @Param('id', ParseIntPipe) id: number,
    @TenantId() rid: number, @Body() dto: UpdateCatalogoItemDto,
    @CurrentUser('id') autorId: number, @CurrentUser('nome') autorNome: string,
  ) {
    return this.service.atualizar(fornecedorId, id, dto, rid, { id: autorId, nome: autorNome ?? 'Usuário' });
  }

  @Get(':id/historico-precos')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Histórico paginado de preços do item (somente leitura)' })
  historico(
    @Param('fornecedorId', ParseIntPipe) fornecedorId: number, @Param('id', ParseIntPipe) id: number,
    @TenantId() rid: number, @Query('pagina') pagina?: string, @Query('tamanho') tamanho?: string,
  ) {
    return this.service.historicoPrecos(fornecedorId, id, rid, Number(pagina) || 1, Number(tamanho) || 20);
  }

  @Delete(':id')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Inativar item (exclusão lógica)' })
  inativar(@Param('fornecedorId', ParseIntPipe) fornecedorId: number, @Param('id', ParseIntPipe) id: number, @TenantId() rid: number) {
    return this.service.inativar(fornecedorId, id, rid);
  }
}
