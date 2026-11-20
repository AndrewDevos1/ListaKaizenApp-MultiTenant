import { Module } from '@nestjs/common';
import { RestaurantesModule } from '../restaurantes/restaurantes.module';
import { SuperAdminTenantGuard } from '../almoxarifado/super-admin-tenant.guard';
import { CatalogoFornecedorController } from './catalogo-fornecedor.controller';
import { CatalogoFornecedorService } from './catalogo-fornecedor.service';

@Module({
  imports: [RestaurantesModule],
  controllers: [CatalogoFornecedorController],
  providers: [CatalogoFornecedorService, SuperAdminTenantGuard],
})
export class CatalogoFornecedorModule {}
