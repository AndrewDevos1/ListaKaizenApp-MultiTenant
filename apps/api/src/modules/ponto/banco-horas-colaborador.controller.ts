import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { Controller, ForbiddenException, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { BancoHorasService } from './banco-horas.service';
import { EspelhoService } from './espelho.service';

@ApiTags('Colaborador — Banco de horas')
@Controller('v1/collaborator/banco-horas')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles('COLLABORATOR' as any, 'ADMIN' as any)
@ApiBearerAuth()
export class BancoHorasColaboradorController {
  constructor(private readonly service: BancoHorasService, private readonly espelho: EspelhoService, private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Lançamentos, semanas e saldo acumulado do próprio colaborador' })
  async consultar(@TenantId() restauranteId: number | null, @CurrentUser('id') usuarioId: number, @Query('competencia') competencia: string) {
    if (!restauranteId) throw new ForbiddenException('Usuário não está vinculado a nenhum restaurante');
    return this.prisma.$transaction(async db => {
      const banco = await this.service.listarProprios(restauranteId, usuarioId, competencia, db);
      const espelho = await this.espelho.consultar(restauranteId, usuarioId, competencia, { comAcumulado: true, db });
      return { ...banco, semanas: espelho.semanas, acumulado: espelho.acumulado };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
