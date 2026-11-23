import { Module } from '@nestjs/common';
import { RestaurantesModule } from '../restaurantes/restaurantes.module';
import { ProntuariosController } from './prontuarios.controller';
import { ProntuariosService } from './prontuarios.service';

@Module({
  imports: [RestaurantesModule],
  controllers: [ProntuariosController],
  providers: [ProntuariosService],
})
export class ProntuariosModule {}
