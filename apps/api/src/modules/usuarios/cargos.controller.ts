import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { CurrentUser, Roles, TenantId } from '../../common/decorators';
import { RolesGuard, TenantGuard } from '../../common/guards';
import { CargosService } from './cargos.service';

@Controller('v1/admin/cargos')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard)
@Roles('ADMIN')
export class CargosController {
  constructor(private readonly cargos: CargosService) {}

  @Get('colaboradores')
  colaboradores(@CurrentUser() ator: any, @TenantId() tenant: number) { return this.cargos.colaboradores(ator, tenant); }

  @Get()
  listar(@CurrentUser() ator: any, @TenantId() tenant: number) { return this.cargos.listar(ator, tenant); }

  @Post()
  criar(@CurrentUser() ator: any, @TenantId() tenant: number, @Body() entrada: any) { return this.cargos.criar(ator, tenant, entrada); }

  @Put(':id')
  editar(@CurrentUser() ator: any, @TenantId() tenant: number, @Param('id', ParseIntPipe) id: number, @Body() entrada: any) { return this.cargos.editar(ator, tenant, id, entrada); }

  @Delete(':id')
  desativar(@CurrentUser() ator: any, @TenantId() tenant: number, @Param('id', ParseIntPipe) id: number) { return this.cargos.desativar(ator, tenant, id); }

  @Put('usuario/:id')
  atribuir(@CurrentUser() ator: any, @TenantId() tenant: number, @Param('id', ParseIntPipe) id: number, @Body() entrada: any) {
    if (entrada === null || typeof entrada !== 'object' || !Object.prototype.hasOwnProperty.call(entrada, 'cargoId') || (entrada.cargoId !== null && !Number.isInteger(entrada.cargoId))) throw new BadRequestException('Cargo inválido');
    return this.cargos.atribuir(ator, tenant, id, entrada.cargoId);
  }
}
