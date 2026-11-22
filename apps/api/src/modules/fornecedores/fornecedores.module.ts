import { Module } from '@nestjs/common';
import { SuperAdminTenantGuard } from '../almoxarifado/super-admin-tenant.guard';
import { FornecedoresController } from './fornecedores.controller';
import { FornecedoresImportService } from './fornecedores-import.service';
import { FornecedoresService } from './fornecedores.service';

@Module({
  controllers: [FornecedoresController],
  providers: [FornecedoresService, FornecedoresImportService, SuperAdminTenantGuard],
  exports: [FornecedoresService],
})
export class FornecedoresModule {}
