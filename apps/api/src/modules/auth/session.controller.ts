import { Body, Controller, Delete, ForbiddenException, Get, Header, HttpCode, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request, Response } from 'express';
import { CurrentUser } from '../../common/decorators';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';

type Current = Awaited<ReturnType<JwtStrategy['validate']>>;
function normal(user: Current) {
  if (user.impersonating || !user.sessao) throw new ForbiddenException('Entre novamente em sua própria conta.');
  return user.sessao;
}

@Controller('v1/auth/sessao')
export class SessionController {
  constructor(private auth: AuthService, private strategy: JwtStrategy) {}

  @Post('renovar')
  @Header('Cache-Control', 'no-store')
  renew(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.sessions.renew(req, res, payload => this.strategy.validate(payload));
  }

  @Get()
  @UseGuards(AuthGuard('jwt'))
  @Header('Cache-Control', 'no-store')
  current(@CurrentUser() user: Current) {
    return normal(user);
  }

  @Post('atividade')
  @UseGuards(AuthGuard('jwt'))
  activity(@CurrentUser() user: Current) {
    return this.auth.sessions.touch(user, normal(user).id);
  }

  @Put()
  @UseGuards(AuthGuard('jwt'))
  save(@CurrentUser() user: Current, @Body() body: { escopo?: unknown; minutos?: unknown }) {
    return this.auth.sessions.save(user, normal(user).id, body?.escopo, body?.minutos);
  }

  @Get('dispositivos')
  @Header('Cache-Control', 'no-store')
  @UseGuards(AuthGuard('jwt'))
  devices(@CurrentUser() user: Current) {
    normal(user);
    return this.auth.sessions.devices(user);
  }

  @Delete('dispositivos/:id')
  @UseGuards(AuthGuard('jwt'))
  @HttpCode(204)
  revoke(@CurrentUser() user: Current, @Param('id') id: string) {
    normal(user);
    return this.auth.sessions.revoke(id, user.id);
  }
}
