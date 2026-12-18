import { Module } from '@nestjs/common';
import { SuperAdminTenantGuard } from '../almoxarifado/super-admin-tenant.guard';
import { FornecedoresController } from './fornecedores.controller';
import { FornecedoresImportService } from './fornecedores-import.service';
import { FornecedoresService } from './fornecedores.service';
import { FornecedorAcessoService } from './fornecedor-acesso.service';
import { FornecedoresLeituraGuard } from './fornecedores-leitura.guard';

@Module({
  controllers: [FornecedoresController],
  providers: [FornecedoresService, FornecedoresImportService, FornecedorAcessoService, SuperAdminTenantGuard, FornecedoresLeituraGuard],
  exports: [FornecedoresService],
})
export class FornecedoresModule {}
