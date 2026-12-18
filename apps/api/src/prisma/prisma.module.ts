import { Global, Module } from '@nestjs/common';
import { TenantGuard } from '../common/guards/tenant.guard';
import { AuthorizationGuard } from '../common/guards/authorization.guard';
import { AuthorizationService } from '../common/guards/authorization.service';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService, TenantGuard, AuthorizationService, AuthorizationGuard],
  exports: [PrismaService, TenantGuard, AuthorizationService, AuthorizationGuard],
})
export class PrismaModule {}
