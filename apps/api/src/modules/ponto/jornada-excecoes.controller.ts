import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Modulo, Roles } from '../../common/decorators';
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
  @Get() listar(@CurrentUser() user: { role: string; restauranteId?: number }, @Query('restauranteId') restauranteId?: string) { return this.service.listar(this.tenant(user, restauranteId)); }
  @Post() salvar(@CurrentUser() user: { id: number; role: string; restauranteId?: number }, @Query('restauranteId') restauranteId: string | undefined, @Body() dto: JornadaExcecaoDto) { return this.service.salvar(this.tenant(user, restauranteId), user.id, dto); }
  @Delete(':id') cancelar(@CurrentUser() user: { id: number; role: string; restauranteId?: number }, @Query('restauranteId') restauranteId: string | undefined, @Param('id', new ParseIntPipe({ errorHttpStatusCode: 400 })) id: number) { return this.service.cancelar(this.tenant(user, restauranteId), user.id, id); }
  private tenant(user: { role: string; restauranteId?: number }, restauranteId?: string) {
    if (user.role === 'SUPER_ADMIN') {
      if (!/^[1-9]\d*$/.test(restauranteId ?? '')) throw new BadRequestException('SUPER_ADMIN deve informar restauranteId positivo na query');
      return Number(restauranteId);
    }
    if (!user.restauranteId) throw new ForbiddenException('Usuário não está vinculado a nenhum restaurante');
    return user.restauranteId;
  }
}
