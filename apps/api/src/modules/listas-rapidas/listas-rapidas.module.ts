import { Module } from '@nestjs/common';
import {
  AdminListasRapidasController,
  CollaboratorListasRapidasController,
} from './listas-rapidas.controller';
import { ListasRapidasService } from './listas-rapidas.service';
import { NotificacoesModule } from '../notificacoes/notificacoes.module';

@Module({
  imports: [NotificacoesModule],
  controllers: [
    CollaboratorListasRapidasController,
    AdminListasRapidasController,
  ],
  providers: [ListasRapidasService],
  exports: [ListasRapidasService],
})
export class ListasRapidasModule {}
