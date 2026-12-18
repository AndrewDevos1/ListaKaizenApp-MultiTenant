import { FolgasService } from './folgas.service';
import { FolgasController, FolgasGestorController } from './folgas.controller';
import { Module } from '@nestjs/common';
import { RestaurantesModule } from '../restaurantes/restaurantes.module';
import { PontoController } from './ponto.controller';
import { PontoService } from './ponto.service';
import { EscalaController } from './escala.controller';
import { EscalaService } from './escala.service';
import { EspelhoService } from './espelho.service';
import { EspelhoController, EspelhoRhController, EspelhoEquipeController } from './espelho.controller';
import { BancoHorasController } from './banco-horas.controller';
import { BancoHorasColaboradorController } from './banco-horas-colaborador.controller';
import { BancoHorasService } from './banco-horas.service';
import { PontoCorrecoesController } from './ponto-correcoes.controller';
import { PontoCorrecoesService } from './ponto-correcoes.service';
import { PontoCorrecoesTenantGuard } from './ponto-correcoes-tenant.guard';
import { JornadaModelosController } from './jornada-modelos.controller';
import { JornadaModelosService } from './jornada-modelos.service';
import { JornadaExcecoesController } from './jornada-excecoes.controller';
import { JornadaExcecoesService } from './jornada-excecoes.service';
import { IntervaloLembreteService } from './intervalo-lembrete.service';
import { IntervaloLembreteQueueService } from './intervalo-lembrete-queue.service';
import { PushModule } from '../push/push.module';

@Module({
  imports: [RestaurantesModule, PushModule],
  controllers: [FolgasController, FolgasGestorController, PontoController, EscalaController, EspelhoController, EspelhoRhController, EspelhoEquipeController, BancoHorasController, BancoHorasColaboradorController, PontoCorrecoesController, JornadaModelosController, JornadaExcecoesController],
  providers: [FolgasService, PontoService, EscalaService, EspelhoService, BancoHorasService, PontoCorrecoesService, PontoCorrecoesTenantGuard, JornadaModelosService, JornadaExcecoesService, IntervaloLembreteService, IntervaloLembreteQueueService],
  exports: [EspelhoService],
})
export class PontoModule {}
