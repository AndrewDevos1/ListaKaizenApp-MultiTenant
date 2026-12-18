import { Module } from '@nestjs/common';
import { UsuariosController } from './usuarios.controller';
import { UsuariosService } from './usuarios.service';
import { RestaurantesModule } from '../restaurantes/restaurantes.module';
import { CargosController } from './cargos.controller';
import { CargosService } from './cargos.service';

@Module({
  imports: [RestaurantesModule],
  controllers: [UsuariosController, CargosController],
  providers: [UsuariosService, CargosService],
  exports: [UsuariosService],
})
export class UsuariosModule {}
