import { SessionController } from './session.controller';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { jwtSecret } from './jwt-secret';
import { ConvitesModule } from '../convites/convites.module';
import { EmailModule } from '../email/email.module';
import { RolesGuard } from '../../common/guards';
import { SuperAdminTenantGuard } from '../almoxarifado/super-admin-tenant.guard';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: jwtSecret(config),
        signOptions: {
          expiresIn: config.get('JWT_EXPIRATION', '7d') as any,
        },
      }),
    }),
    ConvitesModule,
    EmailModule,
  ],
  controllers: [AuthController, SessionController],
  providers: [AuthService, JwtStrategy, RolesGuard, SuperAdminTenantGuard],
  exports: [AuthService],
})
export class AuthModule {}
