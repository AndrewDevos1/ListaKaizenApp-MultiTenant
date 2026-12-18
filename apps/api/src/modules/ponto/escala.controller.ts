import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { CriarEscalaDto } from './dto/criar-escala.dto';
import { EscalaService } from './escala.service';
import { AtorJornada, usuarioJornada } from './jornada-delegacao';

@ApiTags('Admin — Escalas de trabalho')
@Controller('v1/admin/escalas-trabalho')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles('ADMIN' as any, 'SUPER_ADMIN' as any, 'COLLABORATOR' as any)
@ApiBearerAuth()
export class EscalaController {
  constructor(private readonly service: EscalaService) {}

  @Get()
  @ApiOperation({ summary: 'Listar escalas de trabalho' })
  async listar(@TenantId() restauranteId: number | null, @CurrentUser() ator: AtorJornada, @Query('usuarioId') usuarioId?: string) {
    const tenant = this.tenant(restauranteId);
    return this.service.listar(tenant, ator.role === 'COLLABORATOR' ? usuarioJornada(usuarioId) : usuarioId ? this.usuarioId(usuarioId) : undefined, ator);
  }

  @Post()
  @ApiOperation({ summary: 'Criar escala de trabalho com vigência' })
  criar(@TenantId() restauranteId: number | null, @CurrentUser() ator: AtorJornada, @Body() dto: CriarEscalaDto) {
    return this.service.criar(this.tenant(restauranteId), ator.id, dto, ator);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Cancelar escala futura e restaurar a escala anterior' })
  cancelar(@TenantId() restauranteId: number | null, @CurrentUser() ator: AtorJornada, @Param('id', new ParseIntPipe({ errorHttpStatusCode: 400 })) id: number) {
    return this.service.cancelar(this.tenant(restauranteId), ator.id, id, ator);
  }

  private tenant(id: number | null) {
    if (!id) throw new ForbiddenException('Usuário não está vinculado a nenhum restaurante');
    return id;
  }

  private usuarioId(value: string) {
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id < 1) throw new BadRequestException('usuarioId inválido');
    return id;
  }
}
