import { Body, Controller, ForbiddenException, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { AtribuirModeloJornadaDto, CriarModeloJornadaDto } from './dto/jornada-modelos.dto';
import { JornadaModelosService } from './jornada-modelos.service';

@ApiTags('Admin — Modelos de jornada')
@Controller('v1/admin/modelos-jornada')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
@ApiBearerAuth()
export class JornadaModelosController {
  constructor(private readonly service: JornadaModelosService) {}
  @Get() listar(@TenantId() restauranteId: number | null) { return this.service.listarModelos(this.tenant(restauranteId)); }
  @Get('atribuicoes') listarAtribuicoes(@TenantId() restauranteId: number | null) { return this.service.listarAtribuicoes(this.tenant(restauranteId)); }
  @Post() criar(@TenantId() restauranteId: number | null, @CurrentUser('id') usuarioId: number, @Body() dto: CriarModeloJornadaDto) { return this.service.criarModelo(this.tenant(restauranteId), usuarioId, dto); }
  @Post(':id/versoes') evoluir(@TenantId() restauranteId: number | null, @CurrentUser('id') usuarioId: number, @Param('id') id: string, @Body() dto: CriarModeloJornadaDto) { return this.service.evoluirModelo(this.tenant(restauranteId), usuarioId, Number(id), dto); }
  @Post('atribuicoes') atribuir(@TenantId() restauranteId: number | null, @CurrentUser('id') usuarioId: number, @Body() dto: AtribuirModeloJornadaDto) { return this.service.atribuir(this.tenant(restauranteId), usuarioId, dto); }
  private tenant(id: number | null) { if (!id) throw new ForbiddenException('Restaurante explícito obrigatório'); return id; }
}
