import { Body, Controller, ForbiddenException, Get, Header, Param, ParseIntPipe, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { AuthorizationGuard, RequireAction } from '../../common/guards/authorization.guard';
import { VinculoPontoDto } from './dto/vinculo-ponto.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthorizationService } from '../../common/guards/authorization.service';
import { EspelhoService } from './espelho.service';

@ApiTags('Colaborador — Espelho de ponto')
@Controller('v1/collaborator/espelho-ponto')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard, AuthorizationGuard)
@Roles('COLLABORATOR' as any, 'ADMIN' as any)
@RequireAction('PONTO_ESPELHO_LER')
@ApiBearerAuth()
export class EspelhoController {
  constructor(private readonly service: EspelhoService) {}

  @Get()
  @ApiOperation({ summary: 'Consultar espelho mensal sem mutar registros' })
  consultar(
    @TenantId() restauranteId: number | null,
    @CurrentUser('id') usuarioId: number,
    @Query('competencia') competencia: string,
    @Query('acumulado') acumulado?: string,
  ) {
    if (!restauranteId) throw new ForbiddenException('Usuário não está vinculado a nenhum restaurante');
    return this.service.consultarColaborador(restauranteId, usuarioId, competencia, acumulado === 'true');
  }
}

@ApiTags('Colaborador — Equipe de ponto')
@Controller('v1/collaborator/equipe/espelho-ponto')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles('COLLABORATOR' as any)
@ApiBearerAuth()
export class EspelhoEquipeController {
  constructor(private readonly service: EspelhoService, private readonly prisma: PrismaService, private readonly authorization: AuthorizationService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async consultar(@CurrentUser() ator: any, @TenantId() restauranteId: number, @Query('usuarioId') usuarioId: string, @Query('competencia') competencia: string) {
    const id = Number(usuarioId);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(restauranteId)) throw new ForbiddenException();
    const alvo = await this.prisma.usuario.findFirst({ where: { id, restauranteId, role: 'COLLABORATOR' }, select: { id: true, restauranteId: true, ativo: true, aprovado: true, areas: { select: { areaId: true } } } });
    if (!alvo || !await this.authorization.allowed(ator, restauranteId, 'PONTO_ESPELHO_EQUIPE_LER', alvo)) throw new ForbiddenException();
    return this.service.consultarRh(restauranteId, id, competencia);
  }
}

@ApiTags('Admin — Espelho de ponto')
@Controller('v1/admin/espelho-ponto')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
@ApiBearerAuth()
export class EspelhoRhController {
  constructor(private readonly service: EspelhoService) {}

  @Put('vinculo/:usuarioId')
  @ApiOperation({ summary: 'Definir o período de apuração do colaborador, incluindo o último dia' })
  salvarVinculo(
    @TenantId() restauranteId: number,
    @CurrentUser('id') adminId: number,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @Body() dto: VinculoPontoDto,
  ) {
    return this.service.salvarVinculo(restauranteId, adminId, usuarioId, dto);
  }

  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Situação do turno pela escala e pelas batidas do restaurante' })
  dashboard(@TenantId() restauranteId: number, @Query('restauranteId') solicitado?: string) {
    if (solicitado !== undefined && Number(solicitado) !== restauranteId) {
      throw new ForbiddenException('Restaurante não autorizado');
    }
    return this.service.dashboardRh(restauranteId);
  }

  @Get('cobertura-jornadas')
  @ApiOperation({ summary: 'Cobertura efetiva de jornadas do tenant' })
  cobertura(@TenantId() restauranteId: number, @Query('data') data?: string) {
    return this.service.coberturaJornadasRh(restauranteId, data);
  }

  @Get('resumo')
  @ApiOperation({ summary: 'Resumo mensal do time sem mutar registros' })
  resumir(@TenantId() restauranteId: number, @Query('competencia') competencia: string) {
    return this.service.resumirRh(restauranteId, competencia);
  }

  @Get('calendario')
  @ApiOperation({ summary: 'Calendário read-only do time por colaborador ou área' })
  calendario(@TenantId() restauranteId: number, @Query('competencia') competencia: string, @Query('usuarioId') usuarioId?: string, @Query('areaId') areaId?: string) {
    const numero = (valor: string | undefined, rotulo: string) => {
      if (!valor) return undefined;
      const id = Number(valor);
      if (!Number.isInteger(id) || id <= 0) throw new ForbiddenException(`${rotulo} inválido`);
      return id;
    };
    return this.service.calendarioRh(restauranteId, competencia, numero(usuarioId, 'Colaborador'), numero(areaId, 'Área'));
  }

  @Get()
  @ApiOperation({ summary: 'Consultar espelho mensal de colaborador do tenant' })
  consultar(@TenantId() restauranteId: number, @Query('usuarioId') usuarioId: string, @Query('competencia') competencia: string) {
    const id = Number(usuarioId);
    if (!Number.isInteger(id) || id <= 0) throw new ForbiddenException('Colaborador inválido');
    return this.service.consultarRh(restauranteId, id, competencia);
  }
}
