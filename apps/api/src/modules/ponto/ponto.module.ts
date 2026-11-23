import { Module } from '@nestjs/common';
import { RestaurantesModule } from '../restaurantes/restaurantes.module';
import { PontoController } from './ponto.controller';
import { PontoService } from './ponto.service';
import { EscalaController } from './escala.controller';
import { EscalaService } from './escala.service';
import { EspelhoService } from './espelho.service';
import { EspelhoController, EspelhoRhController } from './espelho.controller';
import { BancoHorasController } from './banco-horas.controller';
import { BancoHorasColaboradorController } from './banco-horas-colaborador.controller';
import { BancoHorasService } from './banco-horas.service';
import { PontoCorrecoesController } from './ponto-correcoes.controller';
import { PontoCorrecoesService } from './ponto-correcoes.service';
import { PontoCorrecoesTenantGuard } from './ponto-correcoes-tenant.guard';

@Module({
  imports: [RestaurantesModule],
  controllers: [PontoController, EscalaController, EspelhoController, EspelhoRhController, BancoHorasController, BancoHorasColaboradorController, PontoCorrecoesController],
  providers: [PontoService, EscalaService, EspelhoService, BancoHorasService, PontoCorrecoesService, PontoCorrecoesTenantGuard],
  exports: [EspelhoService],
})
export class PontoModule {}
