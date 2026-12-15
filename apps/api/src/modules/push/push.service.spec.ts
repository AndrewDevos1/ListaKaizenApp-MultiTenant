import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { createECDH } from 'node:crypto';
import * as webpush from 'web-push';
import { PushService } from './push.service';
import { validatePushEndpoint, validatePushSubscription } from './push-subscription.validation';

jest.mock('web-push', () => ({ setVapidDetails: jest.fn(), sendNotification: jest.fn() }));
const p256dh = createECDH('prime256v1').generateKeys().toString('base64url');
const auth = Buffer.alloc(16, 7).toString('base64url');
const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic-device', keys: { p256dh, auth } };
const identity = { id: 11, usuarioId: 7, p256dh, auth };
const payload = { title: 'Gestão Kaizen', body: 'Aviso sintético', url: '/collaborator/ponto' };

function makeService(configured = true) {
  const tx = {
    $executeRaw: jest.fn(),
    pushSubscription: { findFirst: jest.fn().mockResolvedValue(null) },
    appLog: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 1 }) },
  };
  const prisma = { pushSubscription: {
    findUnique: jest.fn().mockResolvedValue(null),
    findFirst: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue({ id: 11 }),
    deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    findMany: jest.fn().mockResolvedValue([{ ...identity, endpoint: subscription.endpoint }]),
  }, appLog: tx.appLog, $transaction: jest.fn((fn) => fn(tx)) };
  tx.pushSubscription = prisma.pushSubscription;
  const config = { get: jest.fn((key: string, fallback?: string) => configured ? ({ VAPID_PUBLIC_KEY: 'synthetic-public', VAPID_PRIVATE_KEY: 'synthetic-private' } as Record<string, string>)[key] ?? fallback : fallback) };
  return { service: new PushService(prisma as any, config as any), prisma, tx };
}

describe('PushService — inscrição vinculada à conta', () => {
  beforeEach(() => jest.clearAllMocks());

  it('registra só os dados validados e devolve apenas ID/status', async () => {
    const { service, prisma } = makeService();
    await expect(service.subscribe(7, subscription)).resolves.toEqual({ id: 11, subscribed: true });
    expect(prisma.pushSubscription.create).toHaveBeenCalledWith({ data: { usuarioId: 7, endpoint: subscription.endpoint, p256dh, auth }, select: { id: true } });
  });

  it('repetição da mesma conta/chaves é idempotente sem modificar a inscrição', async () => {
    const { service, prisma } = makeService();
    prisma.pushSubscription.findUnique.mockResolvedValue(identity);
    await expect(service.subscribe(7, subscription)).resolves.toEqual({ id: 11, subscribed: true });
    expect(prisma.pushSubscription.create).not.toHaveBeenCalled();
  });

  it('outra conta não toma a inscrição nem obtém seu ID no status', async () => {
    const { service, prisma } = makeService();
    prisma.pushSubscription.findUnique.mockResolvedValue(identity);
    await expect(service.subscribe(8, subscription)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.subscriptionStatus(8, subscription)).resolves.toEqual({ subscribed: false });
    expect(prisma.pushSubscription.create).not.toHaveBeenCalled();
  });

  it('chaves diferentes não sobrescrevem a inscrição mesmo na mesma conta', async () => {
    const { service, prisma } = makeService();
    prisma.pushSubscription.findUnique.mockResolvedValue({ ...identity, auth: Buffer.alloc(16, 8).toString('base64url') });
    await expect(service.subscribe(7, subscription)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.subscriptionStatus(7, subscription)).resolves.toEqual({ subscribed: false });
    expect(prisma.pushSubscription.create).not.toHaveBeenCalled();
  });

  it('status positivo depende do registro da conta atual, não da inscrição local', async () => {
    const { service, prisma } = makeService();
    await expect(service.subscriptionStatus(7, subscription)).resolves.toEqual({ subscribed: false });
    prisma.pushSubscription.findUnique.mockResolvedValue(identity);
    await expect(service.subscriptionStatus(7, subscription)).resolves.toEqual({ id: 11, subscribed: true });
  });

  it.each([7, 8])('conflito unique de criação relê o vencedor (proprietário %i)', async (usuarioId) => {
    const { service, prisma } = makeService();
    prisma.pushSubscription.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...identity, usuarioId });
    prisma.pushSubscription.create.mockRejectedValue({ code: 'P2002' });
    if (usuarioId === 7) await expect(service.subscribe(7, subscription)).resolves.toEqual({ id: 11, subscribed: true });
    else await expect(service.subscribe(7, subscription)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.pushSubscription.findUnique).toHaveBeenCalledTimes(2);
  });

  it('erro de banco diferente de unique é propagado, sem presumir inscrição ativa', async () => {
    const { service, prisma } = makeService();
    prisma.pushSubscription.create.mockRejectedValue(new Error('synthetic database unavailable'));
    await expect(service.subscribe(7, subscription)).rejects.toThrow('synthetic database unavailable');
  });

  it('remoção é idempotente e sempre limitada ao usuário autenticado', async () => {
    const { service, prisma } = makeService();
    prisma.pushSubscription.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.unsubscribe(8, subscription.endpoint)).resolves.toEqual({ message: 'Inscrição removida' });
    expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { usuarioId: 8, endpoint: subscription.endpoint } });
  });

  it('DELETE alcança tanto o endpoint recebido quanto a versão canônica registrada', async () => {
    const { service, prisma } = makeService();
    const input = 'HTTPS://FCM.GOOGLEAPIS.COM:443/fcm/send/synthetic-device';
    await service.subscribe(7, { ...subscription, endpoint: input });
    await service.unsubscribe(7, input);
    expect(prisma.pushSubscription.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ endpoint: subscription.endpoint }) }));
    expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { usuarioId: 7, endpoint: { in: [input, subscription.endpoint] } } });
  });

  it('sem VAPID, não registra nem promete serviço disponível', async () => {
    const { service, prisma } = makeService(false);
    expect(service.getVapidPublicKey()).toEqual({ publicKey: '' });
    await expect(service.subscribe(7, subscription)).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(service.sendToUser(7, payload)).resolves.toEqual({ status: 'disabled', results: [] });
    expect(prisma.pushSubscription.create).not.toHaveBeenCalled();
    expect(webpush.sendNotification).not.toHaveBeenCalled();
  });

  it('configuração VAPID inválida degrada sem impedir a criação do serviço', async () => {
    jest.mocked(webpush.setVapidDetails).mockImplementationOnce(() => { throw new Error('synthetic secret must not be logged'); });
    const { service } = makeService();
    expect(service.getVapidPublicKey()).toEqual({ publicKey: '' });
    await expect(service.sendToUser(7, payload)).resolves.toEqual({ status: 'disabled', results: [] });
  });
});

describe('validação de destinos e chaves Web Push', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/test?opaque=token',
    'https://updates.push.services.mozilla.com/wpush/v2/test',
    'https://web.push.apple.com/test',
    'https://wns2-db5p.notify.windows.com/w/?token=test',
  ])('permite provedor conhecido: %s', (endpoint) => expect(validatePushEndpoint(endpoint)).toBe(endpoint));

  it.each([
    'http://fcm.googleapis.com/test', 'https://127.0.0.1/test', 'https://[::1]/test',
    'https://10.0.0.1/test', 'https://169.254.169.254/latest/meta-data', 'https://localhost/test',
    'https://fcm.googleapis.com.evil.example/test', 'https://evilpush.apple.com/test',
    'https://evilnotify.windows.com/test', 'https://fcm.googleapis.com@evil.example/test',
    'https://user:pass@fcm.googleapis.com/test', 'https://fcm.googleapis.com:8443/test',
    'https://fcm.googleapis.com/test#fragment', 'https://fcm.googleapis.com\\@127.0.0.1/test',
    'https://fcm.googleapis.com/line\nbreak', ' https://fcm.googleapis.com/test',
  ])('rejeita destino arbitrário/ambíguo: %s', (endpoint) => expect(() => validatePushEndpoint(endpoint)).toThrow(BadRequestException));

  it('valida a curva P-256 e o segredo de 16 bytes, sem aceitar só o tamanho', () => {
    expect(validatePushSubscription(subscription)).toEqual(subscription);
    expect(() => validatePushSubscription({ ...subscription, keys: { ...subscription.keys, p256dh: Buffer.alloc(65, 4).toString('base64url') } })).toThrow(BadRequestException);
    expect(() => validatePushSubscription({ ...subscription, keys: { ...subscription.keys, auth: Buffer.alloc(15).toString('base64url') } })).toThrow(BadRequestException);
    expect(() => validatePushSubscription({ ...subscription, keys: { ...subscription.keys, auth: `${auth}!` } })).toThrow(BadRequestException);
  });
});

describe('PushService — resultado do provedor e prazo', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2026-12-04T15:00:00.000Z'));
    jest.mocked(webpush.sendNotification).mockResolvedValue({ statusCode: 201, body: '', headers: {} });
  });
  afterEach(() => jest.useRealTimers());

  it('retorna aceitação (não entrega), filtro da conta/dispositivo e TTL limitado ao prazo', async () => {
    const { service, prisma } = makeService();
    const expiresAt = new Date(Date.now() + 20000);
    await expect(service.sendToUser(7, { ...payload, tag: 'intervalo-42' }, { restauranteId: 3, subscriptionIds: [11], excludeSubscriptionIds: [12], expiresAt, ttlSeconds: 120, timeoutMs: 3000, topic: 'intervalo-42' })).resolves.toEqual({ status: 'processed', results: [{ subscriptionId: 11, status: 'accepted', statusCode: 201 }] });
    expect(prisma.pushSubscription.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { usuarioId: 7, usuario: { ativo: true, aprovado: true, restauranteId: 3 }, id: { in: [11], notIn: [12] } } }));
    expect(webpush.sendNotification).toHaveBeenCalledWith(subscription, JSON.stringify({ ...payload, tag: 'intervalo-42', expiresAt: expiresAt.toISOString() }), expect.objectContaining({ TTL: 20, timeout: 3000, topic: 'intervalo-42' }));
  });

  it('não consulta nem envia quando o prazo já expirou', async () => {
    const { service, prisma } = makeService();
    await expect(service.sendToUser(7, payload, { expiresAt: new Date(Date.now() - 1) })).resolves.toEqual({ status: 'expired', results: [] });
    expect(prisma.pushSubscription.findMany).not.toHaveBeenCalled();
    expect(webpush.sendNotification).not.toHaveBeenCalled();
  });

  it('revalida prazo depois da leitura de inscrições', async () => {
    const { service, prisma } = makeService();
    const expiresAt = new Date(Date.now() + 1000);
    prisma.pushSubscription.findMany.mockImplementationOnce(async () => { jest.advanceTimersByTime(1001); return [{ ...identity, endpoint: subscription.endpoint }]; });
    await expect(service.sendToUser(7, payload, { expiresAt })).resolves.toEqual({ status: 'processed', results: [{ subscriptionId: 11, status: 'expired' }] });
    expect(webpush.sendNotification).not.toHaveBeenCalled();
  });

  it('inscrição antiga com URL insegura nunca gera requisição', async () => {
    const { service, prisma } = makeService();
    prisma.pushSubscription.findMany.mockResolvedValue([{ ...identity, endpoint: 'https://127.0.0.1/internal' }]);
    await expect(service.sendToUser(7, payload)).resolves.toEqual({ status: 'processed', results: [{ subscriptionId: 11, status: 'invalid' }] });
    expect(webpush.sendNotification).not.toHaveBeenCalled();
  });

  it.each([404, 410])('remove inscrição inválida %i de modo idempotente', async (statusCode) => {
    const { service, prisma } = makeService();
    jest.mocked(webpush.sendNotification).mockRejectedValue({ statusCode, endpoint: subscription.endpoint, body: 'secret' });
    prisma.pushSubscription.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.sendToUser(7, payload)).resolves.toEqual({ status: 'processed', results: [{ subscriptionId: 11, status: 'invalid', statusCode }] });
    expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { id: 11, usuarioId: 7 } });
  });

  it.each([[429, 'transient-failure'], [503, 'transient-failure'], [408, 'transient-failure'], [302, 'permanent-failure'], [400, 'permanent-failure'], [401, 'permanent-failure'], [403, 'permanent-failure'], [413, 'permanent-failure']] as const)('classifica %i sem apagar inscrição ou seguir redirect', async (statusCode, status) => {
    const { service, prisma } = makeService();
    jest.mocked(webpush.sendNotification).mockRejectedValue({ statusCode, body: 'synthetic secret', headers: { location: 'https://127.0.0.1' } });
    await expect(service.sendToUser(7, payload)).resolves.toEqual({ status: 'processed', results: [{ subscriptionId: 11, status, statusCode }] });
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
    expect(prisma.pushSubscription.deleteMany).not.toHaveBeenCalled();
  });

  it('falha de rede permanece separada das inscrições já aceitas', async () => {
    const { service, prisma } = makeService();
    prisma.pushSubscription.findMany.mockResolvedValue([{ ...identity, endpoint: subscription.endpoint }, { ...identity, id: 12, endpoint: `${subscription.endpoint}-2` }]);
    jest.mocked(webpush.sendNotification).mockResolvedValueOnce({ statusCode: 201, body: '', headers: {} }).mockRejectedValueOnce(new Error('Socket timeout'));
    await expect(service.sendToUser(7, payload)).resolves.toEqual({ status: 'processed', results: [{ subscriptionId: 11, status: 'accepted', statusCode: 201 }, { subscriptionId: 12, status: 'transient-failure' }] });
  });

  it.each([['30', 30], ['Fri, 04 Dec 2026 15:00:45 GMT', 45], ['nonsense', undefined], ['-1', undefined], ['2.5', undefined]] as const)('preserva Retry-After válido para o futuro worker: %s', async (value, expected) => {
    const { service } = makeService();
    jest.mocked(webpush.sendNotification).mockRejectedValue({ statusCode: 429, headers: { 'retry-after': value } });
    const report = await service.sendToUser(7, payload);
    expect(report.results[0].retryAfterSeconds).toBe(expected);
    expect(report.results[0]).not.toHaveProperty('headers');
  });

  it('normaliza deep link externo para caminho interno', async () => {
    const { service } = makeService();
    await service.sendToUser(7, { ...payload, url: '//evil.example' });
    expect(JSON.parse(jest.mocked(webpush.sendNotification).mock.calls[0][1] as string).url).toBe('/');
  });

  it('rejeita TTL e topic inválidos antes de qualquer envio', async () => {
    const { service } = makeService();
    await expect(service.sendToUser(7, payload, { ttlSeconds: -1 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.sendToUser(7, payload, { topic: 'invalid topic' })).rejects.toBeInstanceOf(BadRequestException);
    expect(webpush.sendNotification).not.toHaveBeenCalled();
  });
});


describe('PushService — teste isolado do operador', () => {
  beforeEach(() => jest.clearAllMocks());
  it('consulta sessão e inscrição do operador no mesmo tenant, nunca altera inscrição do alvo', async () => {
    const { service, prisma, tx } = makeService();
    (prisma as any).impersonationSession = { findFirst: jest.fn().mockResolvedValue({ id: 21 }) };
    (prisma as any).usuario = { findFirst: jest.fn().mockResolvedValue({ id: 4 }) };
    tx.pushSubscription.findFirst.mockResolvedValue({ id: 11 });
    const send = jest.spyOn(service, 'sendToUser').mockResolvedValue({ status: 'processed', results: [{ subscriptionId: 11, status: 'accepted' }] });
    await expect(service.sendOperatorTest(4, 7, 3, 21, 11)).resolves.toEqual({ providerAccepted: true, delivered: false, sound: 'best-effort', test: true });
    expect((prisma as any).impersonationSession.findFirst).toHaveBeenCalledWith({ where: expect.objectContaining({ id: 21, operatorId: 4, targetUserId: 7, restauranteId: 3, endedAt: null, revokedAt: null, expiresAt: { gt: expect.any(Date) } }), select: { id: true } });
    expect(tx.pushSubscription.findFirst).toHaveBeenCalledWith({ where: { id: 11, usuarioId: 4, usuario: { role: 'SUPER_ADMIN', ativo: true, aprovado: true } }, select: { id: true } });
    expect(send).toHaveBeenCalledWith(4, expect.objectContaining({ title: 'Teste de lembrete de intervalo', url: '/' }), expect.objectContaining({ subscriptionIds: [11], ttlSeconds: 30, expiresAt: expect.any(Date) }));
    expect(prisma.pushSubscription.create).not.toHaveBeenCalled();
    expect(prisma.pushSubscription.deleteMany).not.toHaveBeenCalled();
  });

  it('limita repetição do mesmo operador e aparelho mesmo após trocar restaurante', async () => {
    const { service, prisma, tx } = makeService();
    (prisma as any).impersonationSession = { findFirst: jest.fn().mockResolvedValue({ id: 21 }) };
    (prisma as any).usuario = { findFirst: jest.fn().mockResolvedValue({ id: 7 }) };
    tx.pushSubscription.findFirst.mockResolvedValue({ id: 11 });
    tx.appLog.findFirst.mockResolvedValue({ criadoEm: new Date(Date.now() - 1_000) });
    const send = jest.spyOn(service, 'sendToUser');
    await expect(service.sendOperatorTest(4, 7, 9, 21, 11)).rejects.toMatchObject({ status: 429 });
    expect(tx.appLog.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.not.objectContaining({ restauranteId: 9 }) }));
    expect(send).not.toHaveBeenCalled();
  });

  it('nega sessão revogada, alvo fora do tenant ou inscrição alheia sem enviar', async () => {
    const { service, prisma, tx } = makeService();
    (prisma as any).impersonationSession = { findFirst: jest.fn().mockResolvedValue(null) };
    (prisma as any).usuario = { findFirst: jest.fn().mockResolvedValue({ id: 4 }) };
    const send = jest.spyOn(service, 'sendToUser');
    await expect(service.sendOperatorTest(4, 7, 3, 21, 11)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    (prisma as any).impersonationSession.findFirst.mockResolvedValue({ id: 21 });
    (prisma as any).usuario.findFirst.mockResolvedValue(null);
    await expect(service.sendOperatorTest(4, 7, 3, 21, 11)).rejects.toThrow();
    (prisma as any).usuario.findFirst.mockResolvedValue({ id: 4 });
    tx.pushSubscription.findFirst.mockResolvedValue(null);
    await expect(service.sendOperatorTest(4, 7, 3, 21, 11)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    expect(tx.appLog.create).not.toHaveBeenCalled();
  });
});

describe('PushService — teste explícito', () => {
  beforeEach(() => jest.clearAllMocks());
  it('revalida owner/tenant/subscription e limita envio ao dispositivo confirmado', async () => {
    const { service, prisma } = makeService();
    prisma.pushSubscription.findFirst.mockResolvedValue({ id: 11 });
    jest.spyOn(service, 'sendToUser').mockResolvedValue({ status: 'processed', results: [{ subscriptionId: 11, status: 'accepted', statusCode: 201 }] });
    await expect(service.sendTest(7, 3, 11)).resolves.toEqual({ providerAccepted: true, delivered: false, sound: 'best-effort' });
    expect(prisma.pushSubscription.findFirst).toHaveBeenCalledWith({ where: { id: 11, usuarioId: 7, usuario: { restauranteId: 3, ativo: true, aprovado: true } }, select: { id: true } });
    expect(service.sendToUser).toHaveBeenCalledWith(7, { title: 'Teste de notificação', body: 'Teste de notificação', url: '/collaborator/ponto', silent: false }, { restauranteId: 3, subscriptionIds: [11] });
  });

  it('serializa e retorna 429 em repetição rápida sem segundo envio', async () => {
    const { service, tx } = makeService();
    tx.pushSubscription.findFirst.mockResolvedValue({ id: 11 });
    tx.appLog.findFirst.mockResolvedValue({ criadoEm: new Date(Date.now() - 1_000) });
    jest.spyOn(service, 'sendToUser');

    await expect(service.sendTest(7, 3, 11)).rejects.toMatchObject({ status: 429 });

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw.mock.calls[0].slice(1)).toEqual([7, 11]);
    expect(service.sendToUser).not.toHaveBeenCalled();
    expect(tx.appLog.create).not.toHaveBeenCalled();
  });

  it('reserva cooldown persistente na transação antes do envio', async () => {
    const { service, tx } = makeService();
    tx.pushSubscription.findFirst.mockResolvedValue({ id: 11 });
    jest.spyOn(service, 'sendToUser').mockResolvedValue({ status: 'processed', results: [{ subscriptionId: 11, status: 'accepted' }] });

    await service.sendTest(7, 3, 11);

    expect(tx.appLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ acao: 'PUSH_TEST', entidade: 'PushSubscription', entidadeId: 11, usuarioId: 7, restauranteId: 3 }) });
    expect(tx.appLog.create.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(service.sendToUser).mock.invocationCallOrder[0]);
  });

  it('não envia quando inscrição não pertence ao owner/tenant', async () => {
    const { service, prisma } = makeService();
    prisma.pushSubscription.findFirst.mockResolvedValue(null);
    jest.spyOn(service, 'sendToUser');
    await expect(service.sendTest(7, 3, 99)).rejects.toThrow();
    expect(service.sendToUser).not.toHaveBeenCalled();
  });
});
