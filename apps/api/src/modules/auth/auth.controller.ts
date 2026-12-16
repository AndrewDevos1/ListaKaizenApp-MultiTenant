import type { Response } from 'express';
import { clearRenewal } from './session';
import { Res, Controller, Post, Get, Put, Delete, Body, Req, UseGuards, BadRequestException, ForbiddenException, HttpCode, Header } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { RegisterRestaurantDto } from './dto/register-restaurant.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { SaveNavbarLayoutDto } from './dto/save-navbar-layout.dto';
import { SaveNavbarStyleDto } from './dto/save-navbar-style.dto';
import { CurrentUser, Roles } from '../../common/decorators';
import { RolesGuard } from '../../common/guards';
import { SuperAdminTenantGuard } from '../almoxarifado/super-admin-tenant.guard';

@ApiTags('Auth')
@Controller('v1/auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('register')
  @ApiOperation({ summary: 'Registrar novo usuário' })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('register-restaurant')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Criar restaurante e solicitar confirmação de e-mail' })
  registerRestaurant(@Body() dto: RegisterRestaurantDto, @Req() request: { ip: string }) {
    return this.authService.registerRestaurant(dto, request.ip);
  }

  @Post('login')
  @ApiOperation({ summary: 'Login' })
  @Header('Cache-Control', 'no-store')
  login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    return this.authService.login(dto, res);
  }

  @Post('forgot-password')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  forgotPassword(@Body() body: { email: string }, @Req() request: { ip: string }) {
    return this.authService.forgotPassword(body?.email, request.ip);
  }

  @Post('reset-password')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  resetPassword(@Body() body: { token: string; newPassword: string }) {
    return this.authService.resetPassword(body?.token, body?.newPassword);
  }

  @Post('email/change')
  @UseGuards(AuthGuard('jwt'))
  @Header('Cache-Control', 'no-store')
  requestEmailChange(@CurrentUser() user: any, @Body() body: { email: string; senhaAtual: string }) {
    return this.authService.requestEmailChange(user.id, body?.email, body?.senhaAtual, user.impersonating);
  }

  @Post('email/request-verification')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  requestVerification(@Body() body: { email: string }, @Req() request: { ip: string }) {
    return this.authService.requestVerification(body?.email, request.ip);
  }

  // Unverified accounts cannot obtain a JWT; use public request-verification.

  @Post('email/verify')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  verifyEmail(@Body() body: { token: string }) {
    return this.authService.verifyEmail(body?.token);
  }

  @Post('impersonation/start')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  startImpersonation(@CurrentUser() user: any, @Body() body: { targetUserId?: unknown; restauranteId?: unknown }) {
    if (user.role !== UserRole.SUPER_ADMIN) throw new ForbiddenException('Apenas SUPER_ADMIN pode personificar');
    const targetUserId = Number(body.targetUserId);
    const restauranteId = Number(body.restauranteId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0 || !Number.isInteger(restauranteId) || restauranteId <= 0) throw new BadRequestException('Usuário alvo e restaurante são obrigatórios');
    return this.authService.startImpersonation(user.id, targetUserId, restauranteId, user.impersonating, user.sessao?.id);
  }

  @Post('impersonation/end')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  endImpersonation(@CurrentUser() user: any) {
    if (!user.impersonationSessionId || !user.operatorId) throw new ForbiddenException('Nenhuma personificação ativa');
    return this.authService.endImpersonation(user.impersonationSessionId, user.operatorId, user.operatorSid);
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  async logout(@CurrentUser() user: any, @Res({ passthrough: true }) res: Response) {
    await this.authService.logout(user.impersonationSessionId, user.operatorId);
    const sid = user.sessao?.id ?? user.operatorSid;
    if (sid) {
      await this.authService.sessions.revoke(sid, user.operatorId ?? user.id);
      clearRenewal(res, sid);
    }
  }

  @Get('profile')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Perfil do usuário logado' })
  getProfile(@CurrentUser() user: any) {
    return this.authService.getProfile(user.id, user.impersonating, user.impersonationSessionId);
  }

  @Put('profile')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Atualizar perfil do usuário logado' })
  updateProfile(
    @CurrentUser() user: any,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.authService.updateProfile(user.id, dto, user.impersonating);
  }

  @Put('avatar')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Atualizar avatar do usuário' })
  updateAvatar(
    @CurrentUser('id') usuarioId: number,
    @Body() body: { avatarBase64: string },
  ) {
    return this.authService.updateAvatar(usuarioId, body.avatarBase64);
  }

  @Delete('avatar')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remover avatar do usuário' })
  removeAvatar(@CurrentUser('id') usuarioId: number) {
    return this.authService.removeAvatar(usuarioId);
  }

  @Post('change-password')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Trocar senha' })
  changePassword(
    @CurrentUser() user: any,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(user.id, dto, user.impersonating);
  }

  @Get('navbar-layout')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Buscar layout do navbar por role' })
  getNavbarLayout() {
    return this.authService.getNavbarLayouts();
  }

  @Post('navbar-layout')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SuperAdminTenantGuard)
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Salvar layout do navbar para uma role' })
  saveNavbarLayout(
    @CurrentUser('role') currentRole: UserRole,
    @Body() dto: SaveNavbarLayoutDto,
  ) {
    return this.authService.saveNavbarLayout(currentRole, dto);
  }

  @Get('navbar-style')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Buscar estilo da navbar do usuário logado' })
  @Header('Cache-Control', 'no-store')
  getNavbarStyle(@CurrentUser() user: any) {
    return this.authService.getNavbarStyle(user);
  }

  @Put('navbar-style')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Salvar estilo da navbar do usuário logado' })
  @Header('Cache-Control', 'no-store')
  saveNavbarStyle(
    @CurrentUser() user: any,
    @Body() dto: SaveNavbarStyleDto,
  ) {
    return this.authService.saveNavbarStyle(user, dto);
  }
}
