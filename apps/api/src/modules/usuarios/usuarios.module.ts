import { Module } from '@nestjs/common';
import { UsuariosController } from './usuarios.controller';
import { AmigoSecretoController } from './amigo-secreto.controller';
import { AmigoSecretoService } from './amigo-secreto.service';
import { AmigoSecretoEnvioService, SimulatedWhatsAppAdapter } from './amigo-secreto-envio.service';
import { WhatsAppPilotService } from './amigo-secreto-whatsapp.service';
import { UsuariosService } from './usuarios.service';
import { RestaurantesModule } from '../restaurantes/restaurantes.module';
import { CargosController } from './cargos.controller';
import { CargosService } from './cargos.service';

@Module({
  imports: [RestaurantesModule],
  controllers: [UsuariosController, CargosController, AmigoSecretoController],
  providers: [UsuariosService, CargosService, AmigoSecretoService, AmigoSecretoEnvioService, SimulatedWhatsAppAdapter, WhatsAppPilotService],
  exports: [UsuariosService],
})
export class UsuariosModule {}
