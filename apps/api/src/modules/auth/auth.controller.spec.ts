import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import * as request from 'supertest';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { RolesGuard } from '../../common/guards';
import { SuperAdminTenantGuard } from '../almoxarifado/super-admin-tenant.guard';

describe('AuthController navbar layout', () => {
  let app: INestApplication;
  const authService = { saveNavbarLayout: jest.fn(), forgotPassword: jest.fn(), requestVerification: jest.fn(), resetPassword: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: authService },
        RolesGuard,
        Reflector,
        SuperAdminTenantGuard,
      ],
    })
      .overrideGuard(AuthGuard('jwt'))
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => {
      req.user = { role: req.header('x-role') };
      next();
    });
    await app.init();
  });

  afterAll(async () => app.close());

  it('forwards reset body newPassword without caching or referrer disclosure', async () => {
    authService.resetPassword.mockResolvedValue({ message: 'ok' });
    await request(app.getHttpServer()).post('/v1/auth/reset-password')
      .send({ token: 'synthetic', newPassword: 'newpassword' })
      .expect(200).expect('Cache-Control', 'no-store').expect('Referrer-Policy', 'no-referrer');
    expect(authService.resetPassword).toHaveBeenCalledWith('synthetic', 'newpassword');
  });

  it('forwards forgot identity with generic body and no-store', async () => {
    authService.forgotPassword.mockResolvedValue({ message: 'generic' });
    await request(app.getHttpServer()).post('/v1/auth/forgot-password')
      .send({ email: 'unknown@test.local' }).expect(200).expect('Cache-Control', 'no-store');
    expect(authService.forgotPassword).toHaveBeenCalledWith('unknown@test.local', expect.any(String));
  });

  it('does not expose authenticated resend; public verification remains available', async () => {
    await request(app.getHttpServer()).post('/v1/auth/email/resend-verification').send({ email: 'pending@test.local' }).expect(404);
  });

  it('accepts verification request without a bearer token and disables caching', async () => {
    authService.requestVerification.mockResolvedValue({ message: 'generic' });
    await request(app.getHttpServer()).post('/v1/auth/email/request-verification')
      .send({ email: 'pending@test.local' }).expect(200).expect('Cache-Control', 'no-store');
    expect(authService.requestVerification).toHaveBeenCalledWith('pending@test.local', expect.any(String));
  });

  it('rejects SUPPLIER navbar layout mutations', async () => {
    await request(app.getHttpServer())
      .post('/v1/auth/navbar-layout')
      .set('x-role', 'SUPPLIER')
      .send({ hiddenGroupIds: [], hiddenItemKeys: [] })
      .expect(403);

    expect(authService.saveNavbarLayout).not.toHaveBeenCalled();
  });

  it('requires SUPER_ADMIN tenant selection', async () => {
    await request(app.getHttpServer())
      .post('/v1/auth/navbar-layout')
      .set('x-role', 'SUPER_ADMIN')
      .send({ hiddenGroupIds: [], hiddenItemKeys: [] })
      .expect(400);

    expect(authService.saveNavbarLayout).not.toHaveBeenCalled();
  });

  it('allows ADMIN navbar layout mutations', async () => {
    authService.saveNavbarLayout.mockResolvedValue({ hiddenGroupIds: [], hiddenItemKeys: [] });

    await request(app.getHttpServer())
      .post('/v1/auth/navbar-layout')
      .set('x-role', 'ADMIN')
      .send({ hiddenGroupIds: [], hiddenItemKeys: [] })
      .expect(201);

    expect(authService.saveNavbarLayout).toHaveBeenCalledWith('ADMIN', { hiddenGroupIds: [], hiddenItemKeys: [] });
  });

  it('allows SUPER_ADMIN navbar layout mutations with tenant selection', async () => {
    await request(app.getHttpServer())
      .post('/v1/auth/navbar-layout?restauranteId=1')
      .set('x-role', 'SUPER_ADMIN')
      .send({ hiddenGroupIds: [], hiddenItemKeys: [] })
      .expect(201);

    expect(authService.saveNavbarLayout).toHaveBeenCalledWith('SUPER_ADMIN', { hiddenGroupIds: [], hiddenItemKeys: [] });
  });
});
