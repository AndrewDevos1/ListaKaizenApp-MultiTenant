import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  ParseIntPipe,
  UseGuards,
  Res,
  HttpCode,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { FornecedoresService } from './fornecedores.service';
import { FornecedorAcessoService } from './fornecedor-acesso.service';
import { CriarConviteFornecedorDto } from './dto/fornecedor-acesso.dto';
import { CreateFornecedorDto } from './dto/create-fornecedor.dto';
import { UpdateFornecedorDto } from './dto/update-fornecedor.dto';
import { CurrentUser, Roles, TenantId } from '../../common/decorators';
import { SuperAdminTenantGuard } from '../almoxarifado/super-admin-tenant.guard';
import { FornecedoresImportService } from './fornecedores-import.service';
import { ConfirmarImportacaoFornecedoresDto, PreviewImportacaoFornecedoresDto } from './dto/importacao-fornecedores.dto';
import { RolesGuard, TenantGuard } from '../../common/guards';
import { FornecedoresLeituraGuard } from './fornecedores-leitura.guard';

const LEITURA = ['ADMIN', 'SUPER_ADMIN', 'COLLABORATOR'] as const;

@ApiTags('Fornecedores')
@Controller('v1/admin/fornecedores')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, SuperAdminTenantGuard)
@ApiBearerAuth()
export class FornecedoresController {
  constructor(
    private fornecedoresService: FornecedoresService,
    private importService: FornecedoresImportService,
    private acessoService: FornecedorAcessoService,
  ) {}

  @Get()
  @Roles(...LEITURA as any)
  @UseGuards(FornecedoresLeituraGuard)
  @ApiOperation({ summary: 'Listar fornecedores do restaurante' })
  @ApiQuery({ name: 'ativo', required: false, enum: ['true', 'false'] })
  findAll(
    @TenantId() restauranteId: number,
    @Query('ativo') ativo?: string,
    @CurrentUser() actor?: { id: number; role: string },
  ) {
    const ativoBool =
      ativo === 'true' ? true : ativo === 'false' ? false : undefined;
    return this.fornecedoresService.findAll(restauranteId, ativoBool, actor?.role === 'COLLABORATOR' ? actor.id : undefined);
  }

  @Get('exportar-csv')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Exportar fornecedores em CSV' })
  async exportarCsv(
    @TenantId() restauranteId: number,
    @Res() res: Response,
  ) {
    const csv = await this.fornecedoresService.exportarCsv(restauranteId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=fornecedores.csv');
    res.send(csv);
  }

  @Get('listas-disponiveis')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Listas do restaurante que podem ser associadas a fornecedores' })
  listasDisponiveis(@TenantId() restauranteId: number) {
    return this.fornecedoresService.listasDisponiveis(restauranteId);
  }

  @Post('importacao/preview')
  @HttpCode(200)
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Pré-visualizar importação CSV (valida o arquivo todo; não grava fornecedores)' })
  preview(
    @Body() dto: PreviewImportacaoFornecedoresDto,
    @TenantId() restauranteId: number,
    @CurrentUser('id') usuarioId: number,
  ) {
    return this.importService.preview(dto, restauranteId, usuarioId);
  }

  @Post('importacao/confirmar')
  @HttpCode(200)
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Confirmar importação (idempotente por token)' })
  confirmar(
    @Body() dto: ConfirmarImportacaoFornecedoresDto,
    @TenantId() restauranteId: number,
    @CurrentUser('id') usuarioId: number,
  ) {
    return this.importService.confirmar(dto.token, restauranteId, usuarioId);
  }

  @Post(':id/acessos/convites')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  convidarAcesso(
    @Param('id', ParseIntPipe) fornecedorId: number,
    @Body() dto: CriarConviteFornecedorDto,
    @TenantId() restauranteId: number,
    @CurrentUser('id') adminId: number,
  ) {
    return this.acessoService.convidar(fornecedorId, restauranteId, adminId, dto.email, dto.expiresInDays);
  }

  @Put(':id/acessos/convites/:conviteId/revogar')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  revogarConviteAcesso(
    @Param('id', ParseIntPipe) fornecedorId: number,
    @Param('conviteId', ParseIntPipe) conviteId: number,
    @TenantId() restauranteId: number,
    @CurrentUser('id') adminId: number,
  ) {
    return this.acessoService.revogarConvite(fornecedorId, conviteId, restauranteId, adminId);
  }

  @Put(':id/acessos/:usuarioId/aprovar')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  aprovarAcesso(
    @Param('id', ParseIntPipe) fornecedorId: number,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @TenantId() restauranteId: number,
    @CurrentUser('id') adminId: number,
  ) {
    return this.acessoService.aprovar(fornecedorId, usuarioId, restauranteId, adminId);
  }

  @Put(':id/acessos/:usuarioId/revogar')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  revogarAcesso(
    @Param('id', ParseIntPipe) fornecedorId: number,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @TenantId() restauranteId: number,
    @CurrentUser('id') adminId: number,
  ) {
    return this.acessoService.revogar(fornecedorId, usuarioId, restauranteId, adminId);
  }

  @Get(':id')
  @Roles(...LEITURA as any)
  @UseGuards(FornecedoresLeituraGuard)
  @ApiOperation({ summary: 'Detalhes do fornecedor' })
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser() actor: { id: number; role: string },
  ) {
    return this.fornecedoresService.findOne(id, restauranteId, actor?.role === 'COLLABORATOR' ? actor.id : undefined);
  }

  @Post()
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Criar fornecedor' })
  create(
    @Body() dto: CreateFornecedorDto,
    @TenantId() restauranteId: number,
  ) {
    return this.fornecedoresService.create(dto, restauranteId);
  }

  @Put(':id')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Atualizar fornecedor' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateFornecedorDto,
    @TenantId() restauranteId: number,
  ) {
    return this.fornecedoresService.update(id, dto, restauranteId);
  }

  @Delete(':id')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Desativar fornecedor (soft delete)' })
  remove(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
  ) {
    return this.fornecedoresService.remove(id, restauranteId);
  }
}
