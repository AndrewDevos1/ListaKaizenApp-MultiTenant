import { Body, Controller, Delete, ForbiddenException, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { JornadaExcecoesService } from './jornada-excecoes.service';
import { JornadaExcecaoDto } from './dto/jornada-excecao.dto';

@ApiTags('Admin — Exceções de jornada')
@Controller('v1/admin/jornada-excecoes')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
@ApiBearerAuth()
export class JornadaExcecoesController {
  constructor(private readonly service: JornadaExcecoesService) {}
  @Post() salvar(@TenantId() tenant: number | null, @CurrentUser('id') adminId: number, @Body() dto: JornadaExcecaoDto) { return this.service.salvar(this.tenant(tenant), adminId, dto); }
  @Delete(':id') cancelar(@TenantId() tenant: number | null, @CurrentUser('id') adminId: number, @Param('id') id: string) { return this.service.cancelar(this.tenant(tenant), adminId, Number(id)); }
  private tenant(id: number | null) { if (!id) throw new ForbiddenException('Usuário não está vinculado a nenhum restaurante'); return id; }
}
