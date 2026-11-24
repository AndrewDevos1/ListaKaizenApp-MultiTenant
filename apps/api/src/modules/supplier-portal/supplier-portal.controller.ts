import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/decorators';
import { RolesGuard } from '../../common/guards';
import { CreateCatalogoItemDto, UpdateCatalogoItemDto } from '../catalogo-fornecedor/dto/catalogo.dto';
import { SupplierPortalService } from './supplier-portal.service';
import { SupplierBindingGuard } from './supplier-binding.guard';

@ApiTags('Portal fornecedor')
@Controller('v1/supplier')
@UseGuards(AuthGuard('jwt'), RolesGuard, SupplierBindingGuard)
@ApiBearerAuth()
@Roles('SUPPLIER' as any)
export class SupplierPortalController {
  constructor(private readonly service: SupplierPortalService) {}

  @Get('profile')
  perfil(@CurrentUser('id') usuarioId: number, @CurrentUser('restauranteId') restauranteId: number) {
    return this.service.perfil(usuarioId, restauranteId);
  }

  @Get('catalog')
  catalogo(@CurrentUser('id') usuarioId: number, @CurrentUser('restauranteId') restauranteId: number) {
    return this.service.catalogo(usuarioId, restauranteId);
  }

  @Post('catalog')
  criar(@CurrentUser('id') usuarioId: number, @CurrentUser('restauranteId') restauranteId: number, @CurrentUser('nome') nome: string, @Body() dto: CreateCatalogoItemDto) {
    return this.service.criar(usuarioId, restauranteId, dto, { id: usuarioId, nome: nome ?? 'Fornecedor' });
  }

  @Get('catalog/:id/price-history')
  historico(@CurrentUser('id') usuarioId: number, @CurrentUser('restauranteId') restauranteId: number, @Param('id', ParseIntPipe) itemId: number) {
    return this.service.historico(usuarioId, restauranteId, itemId);
  }

  @Put('catalog/:id')
  atualizar(
    @CurrentUser('id') usuarioId: number,
    @CurrentUser('restauranteId') restauranteId: number,
    @CurrentUser('nome') nome: string,
    @Param('id', ParseIntPipe) itemId: number,
    @Body() dto: UpdateCatalogoItemDto,
  ) {
    return this.service.atualizar(usuarioId, restauranteId, itemId, dto, { id: usuarioId, nome: nome ?? 'Fornecedor' });
  }
}
