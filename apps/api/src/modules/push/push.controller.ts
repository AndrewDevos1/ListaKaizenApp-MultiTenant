import { Body, Controller, Delete, ForbiddenException, Get, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PushService } from './push.service';
import { CurrentUser, Roles } from '../../common/decorators';
import { RolesGuard } from '../../common/guards';
import { OperatorPushTestDto, PushEndpointDto, PushSubscriptionDto, PushTestDto } from './push-subscription.dto';

type PushUser = { id: number; restauranteId?: number; impersonating?: boolean; impersonationSessionId?: number; operatorId?: number };

@ApiTags('Push')
@Controller('v1/push')
export class PushController {
  constructor(private readonly pushService: PushService) {}

  @Get('vapid-public-key')
  @ApiOperation({ summary: 'Obter chave pública VAPID' })
  getVapidPublicKey() {
    return this.pushService.getVapidPublicKey();
  }

  private directUser(user: PushUser): number {
    if (user.impersonating || user.impersonationSessionId || user.operatorId) {
      throw new ForbiddenException('Gerencie notificações apenas na sua própria conta');
    }
    return user.id;
  }

  @Post('test')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('COLLABORATOR' as any, 'ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Enviar notificação de teste ao dispositivo confirmado' })
  test(@CurrentUser() user: PushUser, @Body() body: PushTestDto) {
    const usuarioId = this.directUser(user);
    if (!Number.isSafeInteger(user.restauranteId) || Number(user.restauranteId) < 1) throw new ForbiddenException('Conta sem tenant válido');
    return this.pushService.sendTest(usuarioId, user.restauranteId!, body.subscriptionId);
  }

  @Post('operator-test')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('COLLABORATOR' as any, 'ADMIN' as any)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Testar lembrete apenas no dispositivo do operador durante personificação' })
  operatorTest(@CurrentUser() user: PushUser, @Body() body: OperatorPushTestDto) {
    if (body.consent !== true || !user.impersonating || !Number.isSafeInteger(user.id) || !Number.isSafeInteger(user.operatorId)
      || user.operatorId === user.id || !Number.isSafeInteger(user.impersonationSessionId)
      || !Number.isSafeInteger(user.restauranteId) || Number(user.restauranteId) < 1) {
      throw new ForbiddenException('Teste requer consentimento e sessão assistida válida');
    }
    return this.pushService.sendOperatorTest(user.operatorId!, user.id, user.restauranteId!, user.impersonationSessionId!, body.subscriptionId);
  }

  @Post('subscription-status')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('COLLABORATOR' as any, 'ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Confirmar inscrição do dispositivo na conta atual' })
  subscriptionStatus(@CurrentUser() user: PushUser, @Body() body: PushSubscriptionDto) {
    return this.pushService.subscriptionStatus(this.directUser(user), body);
  }

  @Post('subscribe')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('COLLABORATOR' as any, 'ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Registrar assinatura push' })
  subscribe(
    @CurrentUser() user: PushUser,
    @Body() body: PushSubscriptionDto,
  ) {
    return this.pushService.subscribe(this.directUser(user), body);
  }

  @Delete('subscribe')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('COLLABORATOR' as any, 'ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remover assinatura push' })
  unsubscribe(
    @CurrentUser() user: PushUser,
    @Body() body: PushEndpointDto,
  ) {
    return this.pushService.unsubscribe(this.directUser(user), body.endpoint);
  }
}
