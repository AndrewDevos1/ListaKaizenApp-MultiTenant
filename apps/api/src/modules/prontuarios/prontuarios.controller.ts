import { Controller, Get, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { ProntuariosService } from './prontuarios.service';

@ApiTags('Admin — Prontuários')
@Controller('v1/admin/prontuarios')
@Modulo('moduloFuncionarios')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
@ApiBearerAuth()
export class ProntuariosController {
  constructor(private readonly service: ProntuariosService) {}

  @Get(':funcionarioId')
  @ApiOperation({ summary: 'Consultar prontuário funcional do funcionário do restaurante selecionado' })
  consultar(@TenantId() restauranteId: number, @Param('funcionarioId', ParseIntPipe) funcionarioId: number) {
    return this.service.consultar(restauranteId, funcionarioId);
  }
}
