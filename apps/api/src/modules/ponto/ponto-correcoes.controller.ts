import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { CorrigirPontoDto, InserirPontoDto } from './dto/corrigir-ponto.dto';
import { PontoCorrecoesService } from './ponto-correcoes.service';
import { PontoCorrecoesTenantGuard } from './ponto-correcoes-tenant.guard';

@ApiTags('Admin — Correções de ponto')
@Controller('v1/admin/ponto/batidas')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, PontoCorrecoesTenantGuard, ModuloGuard)
@Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
@ApiBearerAuth()
export class PontoCorrecoesController {
  constructor(private readonly service: PontoCorrecoesService) {}

  @Get()
  listar(@TenantId() restauranteId: number, @Query('usuarioId', ParseIntPipe) usuarioId: number, @Query('data') data: string) {
    const dataParseada = new Date(`${data}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(dataParseada.valueOf()) || dataParseada.toISOString().slice(0, 10) !== data) throw new BadRequestException('Data inválida');
    return this.service.listar(restauranteId, usuarioId, data);
  }

  @Post()
  inserir(@TenantId() restauranteId: number, @CurrentUser('id') atorId: number, @Body() dto: InserirPontoDto) { return this.service.inserir(restauranteId, atorId, dto); }

  @Patch(':id')
  corrigir(@TenantId() restauranteId: number, @CurrentUser('id') atorId: number, @Param('id', ParseIntPipe) id: number, @Body() dto: CorrigirPontoDto) { return this.service.corrigir(restauranteId, atorId, id, dto); }

  @Delete(':id')
  remover(@TenantId() restauranteId: number, @CurrentUser('id') atorId: number, @Param('id', ParseIntPipe) id: number, @Body() dto: CorrigirPontoDto) { return this.service.remover(restauranteId, atorId, id, dto); }
}
