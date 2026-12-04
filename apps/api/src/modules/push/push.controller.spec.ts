import { ForbiddenException, ValidationPipe } from '@nestjs/common';
import { PushController } from './push.controller';
import { PushSubscriptionDto } from './push-subscription.dto';

describe('PushController — conta direta e DTO', () => {
  const body = { endpoint: 'https://fcm.googleapis.com/test', keys: { p256dh: 'synthetic', auth: 'synthetic' } };
  const make = () => {
    const service = { subscribe: jest.fn(), subscriptionStatus: jest.fn(), unsubscribe: jest.fn() };
    return { service, controller: new PushController(service as any) };
  };

  it.each([{ impersonating: true }, { impersonationSessionId: 1 }, { operatorId: 1 }])('personificação não inscreve, consulta nem remove', (flags) => {
    const { service, controller } = make();
    const user = { id: 7, ...flags };
    expect(() => controller.subscribe(user, body)).toThrow(ForbiddenException);
    expect(() => controller.subscriptionStatus(user, body)).toThrow(ForbiddenException);
    expect(() => controller.unsubscribe(user, body)).toThrow(ForbiddenException);
    for (const method of Object.values(service)) expect(method).not.toHaveBeenCalled();
  });

  it('opera com ID autenticado, nunca usuário indicado no corpo', () => {
    const { service, controller } = make();
    controller.subscribe({ id: 7 }, body);
    controller.subscriptionStatus({ id: 7 }, body);
    controller.unsubscribe({ id: 7 }, body);
    expect(service.subscribe).toHaveBeenCalledWith(7, body);
    expect(service.subscriptionStatus).toHaveBeenCalledWith(7, body);
    expect(service.unsubscribe).toHaveBeenCalledWith(7, body.endpoint);
  });

  it('aceita expirationTime do navegador e rejeita destinatário/keys ausentes', async () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    const metadata = { type: 'body' as const, metatype: PushSubscriptionDto };
    await expect(pipe.transform({ ...body, expirationTime: null }, metadata)).resolves.toEqual({ ...body, expirationTime: null });
    await expect(pipe.transform({ ...body, usuarioId: 8 }, metadata)).rejects.toThrow();
    await expect(pipe.transform({ endpoint: body.endpoint }, metadata)).rejects.toThrow();
    await expect(pipe.transform({ ...body, keys: { ...body.keys, extra: 'unexpected' } }, metadata)).rejects.toThrow();
  });
});
