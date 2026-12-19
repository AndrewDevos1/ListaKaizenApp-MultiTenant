import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { CurrentUser, Roles, TenantId } from '../../common/decorators';
import { RolesGuard, TenantGuard } from '../../common/guards';
import { AmigoSecretoService } from './amigo-secreto.service';

@Controller('v1/admin/amigo-secreto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard)
@Roles('ADMIN' as any)
export class AmigoSecretoController {
  constructor(private readonly service: AmigoSecretoService) {}
  @Get() list(@TenantId() tenant: number, @CurrentUser() actor: any) { return this.service.list(tenant, actor); }
  @Get(':id/pairs') pairs(@TenantId() tenant: number, @CurrentUser() actor: any, @Param('id', ParseIntPipe) id: number) { return this.service.pairs(tenant, actor, id); }
  @Get(':id') detail(@TenantId() tenant: number, @CurrentUser() actor: any, @Param('id', ParseIntPipe) id: number) { return this.service.detail(tenant, actor, id); }
  @Post() create(@TenantId() tenant: number, @CurrentUser() actor: any, @Body() input: any) { return this.service.create(tenant, actor, input); }
  @Put(':id') update(@TenantId() tenant: number, @CurrentUser() actor: any, @Param('id', ParseIntPipe) id: number, @Body() input: any) { return this.service.update(tenant, actor, id, input); }
  @Post(':id/draw') draw(@TenantId() tenant: number, @CurrentUser() actor: any, @Param('id', ParseIntPipe) id: number) { return this.service.draw(tenant, actor, id); }
  @Post(':id/finalize') finalize(@TenantId() tenant: number, @CurrentUser() actor: any, @Param('id', ParseIntPipe) id: number) { return this.service.finalize(tenant, actor, id); }
  @Post(':id/reveal') reveal(@TenantId() tenant: number, @CurrentUser() actor: any, @Param('id', ParseIntPipe) id: number) { return this.service.reveal(tenant, actor, id); }
}
