import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { IsBoolean, IsString, Matches, MaxLength } from 'class-validator';
import { CurrentUser, Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { FolgasService } from './folgas.service';

class SolicitarFolgaDto {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) data: string;
  @IsString() @Matches(/^[a-f0-9]{64}$/) assinatura: string;
}
class MotivoFolgaDto {
  @IsString() @Matches(/\S/, { message: 'Informe o motivo.' }) @MaxLength(500) motivo: string;
}
class ConfigurarFolgaDto {
  @IsBoolean() habilitada: boolean;
}

@ApiTags('Colaborador — Folgas')
@ApiBearerAuth()
@Controller('v1/collaborator/folgas')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles(UserRole.COLLABORATOR)
export class FolgasController {
  constructor(private readonly service: FolgasService) {}

  @Get()
  listar(@TenantId() tenant: number, @CurrentUser('id') id: number) {
    return this.service.listar(tenant, id);
  }

  @Get('previa')
  previa(@TenantId() tenant: number, @CurrentUser('id') id: number, @Query('data') data: string) {
    return this.service.previa(tenant, id, data);
  }

  @Post()
  solicitar(@TenantId() tenant: number, @CurrentUser('id') id: number, @Body() dto: SolicitarFolgaDto) {
    return this.service.solicitar(tenant, id, dto.data, dto.assinatura);
  }

  @Put(':id/retirar')
  retirar(@TenantId() tenant: number, @CurrentUser('id') usuario: number, @Param('id', ParseIntPipe) id: number) {
    return this.service.decidir(tenant, usuario, id, 'RETIRADA');
  }
}

@ApiTags('Gestor — Folgas')
@ApiBearerAuth()
@Controller('v1/admin/folgas')
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
export class FolgasGestorController {
  constructor(private readonly service: FolgasService) {}

  @Get()
  listar(@TenantId() tenant: number) {
    return this.service.listar(tenant);
  }

  @Put('configuracao')
  configurar(@TenantId() tenant: number, @CurrentUser('id') ator: number, @Body() dto: ConfigurarFolgaDto) {
    return this.service.configurar(tenant, ator, dto.habilitada);
  }

  @Get(':id/previa')
  previa(@TenantId() tenant: number, @Param('id', ParseIntPipe) id: number) {
    return this.service.previaGestor(tenant, id);
  }

  @Put(':id/aprovar')
  aprovar(@TenantId() tenant: number, @CurrentUser('id') ator: number, @Param('id', ParseIntPipe) id: number) {
    return this.service.decidir(tenant, ator, id, 'APROVADA');
  }

  @Put(':id/recusar')
  recusar(@TenantId() tenant: number, @CurrentUser('id') ator: number, @Param('id', ParseIntPipe) id: number, @Body() dto: MotivoFolgaDto) {
    return this.service.decidir(tenant, ator, id, 'RECUSADA', dto.motivo);
  }

  @Put(':id/cancelar')
  cancelar(@TenantId() tenant: number, @CurrentUser('id') ator: number, @Param('id', ParseIntPipe) id: number, @Body() dto: MotivoFolgaDto) {
    return this.service.decidir(tenant, ator, id, 'CANCELADA', dto.motivo);
  }

  @Put(':id/estornar')
  estornar(@TenantId() tenant: number, @CurrentUser('id') ator: number, @Param('id', ParseIntPipe) id: number, @Body() dto: MotivoFolgaDto) {
    return this.service.decidir(tenant, ator, id, 'ESTORNADA', dto.motivo);
  }

  @Put(':id/efetivar')
  efetivar(@TenantId() tenant: number, @CurrentUser('id') ator: number, @Param('id', ParseIntPipe) id: number) {
    return this.service.decidir(tenant, ator, id, 'EFETIVADA');
  }
}
