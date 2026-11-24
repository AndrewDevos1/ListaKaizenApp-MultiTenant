import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { RestaurantesModule } from './modules/restaurantes/restaurantes.module';
import { ItemsModule } from './modules/items/items.module';
import { AreasModule } from './modules/areas/areas.module';
import { ListasModule } from './modules/listas/listas.module';
import { SubmissoesModule } from './modules/submissoes/submissoes.module';
import { UsuariosModule } from './modules/usuarios/usuarios.module';
import { NotificacoesModule } from './modules/notificacoes/notificacoes.module';
import { ConvitesModule } from './modules/convites/convites.module';
import { LogsModule } from './modules/logs/logs.module';
import { PushModule } from './modules/push/push.module';
import { ImportModule } from './modules/import/import.module';
import { PontoModule } from './modules/ponto/ponto.module';
import { AusenciasModule } from './modules/ausencias/ausencias.module';
import { AtestadosModule } from './modules/atestados/atestados.module';
import { CatalogoFornecedorModule } from './modules/catalogo-fornecedor/catalogo-fornecedor.module';
import { FornecedoresModule } from './modules/fornecedores/fornecedores.module';
import { EntregasEpiModule } from './modules/entregas-epi/entregas-epi.module';
import { CotacoesModule } from './modules/cotacoes/cotacoes.module';
import { ListasRapidasModule } from './modules/listas-rapidas/listas-rapidas.module';
import { ChecklistsModule } from './modules/checklists/checklists.module';
import { ProntuariosModule } from './modules/prontuarios/prontuarios.module';
import { POPModule } from './modules/pop/pop.module';
import { ContadorModule } from './modules/contador/contador.module';
import { SupplierPortalModule } from './modules/supplier-portal/supplier-portal.module';
import { AuditContextInterceptor } from './common/audit/audit-context.interceptor';

@Module({
  providers: [{ provide: APP_INTERCEPTOR, useClass: AuditContextInterceptor }],
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    RestaurantesModule,
    ItemsModule,
    AreasModule,
    ListasModule,
    SubmissoesModule,
    UsuariosModule,
    FornecedoresModule,
    CatalogoFornecedorModule,
    EntregasEpiModule,
    CotacoesModule,
    ListasRapidasModule,
    ChecklistsModule,
    ProntuariosModule,
    POPModule,
    NotificacoesModule,
    ConvitesModule,
    LogsModule,
    PushModule,
    ImportModule,
    PontoModule,
    AusenciasModule,
    AtestadosModule,
    ContadorModule,
    SupplierPortalModule,
  ],
})
export class AppModule {}
