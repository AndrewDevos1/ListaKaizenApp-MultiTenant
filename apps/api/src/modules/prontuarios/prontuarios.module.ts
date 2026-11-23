import { Module } from '@nestjs/common';
import { RestaurantesModule } from '../restaurantes/restaurantes.module';
import { ProntuariosController } from './prontuarios.controller';
import { DocumentosFuncionarioService } from './documentos-funcionario.service';
import { ProntuariosService } from './prontuarios.service';

@Module({
  imports: [RestaurantesModule],
  controllers: [ProntuariosController],
  providers: [ProntuariosService, DocumentosFuncionarioService, { provide: 'PRIVATE_DOCUMENT_STORAGE', useFactory: () => process.env.PRIVATE_DOCUMENT_STORAGE }],
  exports: [DocumentosFuncionarioService],
})
export class ProntuariosModule {}
