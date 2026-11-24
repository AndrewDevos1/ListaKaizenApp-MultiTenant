import { Module } from '@nestjs/common';
import { SupplierPortalController } from './supplier-portal.controller';
import { SupplierPortalService } from './supplier-portal.service';
import { SupplierBindingGuard } from './supplier-binding.guard';

@Module({
  controllers: [SupplierPortalController],
  providers: [SupplierPortalService, SupplierBindingGuard],
})
export class SupplierPortalModule {}
