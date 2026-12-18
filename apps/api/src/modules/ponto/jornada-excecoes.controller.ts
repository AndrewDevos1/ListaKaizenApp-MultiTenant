import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Modulo, Roles } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { JornadaExcecoesService } from './jornada-excecoes.service';
import { JornadaExcecaoDto } from './dto/jornada-excecao.dto';
import { AtorJornada, usuarioJornada } from './jornada-delegacao';

@ApiTags('Admin — Exceções de jornada')
@Controller('v1/admin/jornada-excecoes')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles('ADMIN' as any, 'SUPER_ADMIN' as any, 'COLLABORATOR' as any)
@ApiBearerAuth()
export class JornadaExcecoesController {
  constructor(private readonly service: JornadaExcecoesService) {}
  @Get() async listar(@CurrentUser() user: AtorJornada, @Query('restauranteId') restauranteId?: string, @Query('usuarioId') usuarioId?: string) {
    const tenant = this.tenant(user, restauranteId);
    return this.service.listar(tenant, user.role === 'COLLABORATOR' ? usuarioJornada(usuarioId) : undefined, user);
  }
  @Post() salvar(@CurrentUser() user: AtorJornada, @Query('restauranteId') restauranteId: string | undefined, @Body() dto: JornadaExcecaoDto) { return this.service.salvar(this.tenant(user, restauranteId), user.id, dto, user); }
  @Delete(':id') cancelar(@CurrentUser() user: AtorJornada, @Query('restauranteId') restauranteId: string | undefined, @Param('id', new ParseIntPipe({ errorHttpStatusCode: 400 })) id: number) { return this.service.cancelar(this.tenant(user, restauranteId), user.id, id, user); }
  private tenant(user: AtorJornada, restauranteId?: string) {
    if (user.role === 'SUPER_ADMIN') {
      if (!/^[1-9]\d*$/.test(restauranteId ?? '')) throw new BadRequestException('SUPER_ADMIN deve informar restauranteId positivo na query');
      return Number(restauranteId);
    }
    if (!user.restauranteId) throw new ForbiddenException('Usuário não está vinculado a nenhum restaurante');
    if (user.role === 'COLLABORATOR' && restauranteId !== undefined && restauranteId !== String(user.restauranteId)) throw new ForbiddenException('Restaurante inválido');
    return user.restauranteId;
  }
}
