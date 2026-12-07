import { ForbiddenException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { PontoController } from './ponto.controller';

describe('PontoController lembrete atual', () => {
  const ponto = {} as any;
  const lembretes = { atual: jest.fn() } as any;
  const controller = new PontoController(ponto, lembretes);

  beforeEach(() => jest.resetAllMocks());

  it('expõe GET intervalo/lembrete', () => {
    expect(Reflect.getMetadata(PATH_METADATA, PontoController.prototype.lembreteAtual)).toBe('intervalo/lembrete');
    expect(Reflect.getMetadata(METHOD_METADATA, PontoController.prototype.lembreteAtual)).toBe(RequestMethod.GET);
  });

  it('delega usuário, tenant e subscription', async () => {
    lembretes.atual.mockResolvedValue({ id: 'a' });
    await expect(controller.lembreteAtual(7, 3, { subscriptionId: 11 })).resolves.toEqual({ id: 'a' });
    expect(lembretes.atual).toHaveBeenCalledWith(7, 3, 11);
  });

  it('recusa tenant ausente sem delegar', () => {
    expect(() => controller.lembreteAtual(7, undefined as any, { subscriptionId: 11 })).toThrow(ForbiddenException);
    expect(lembretes.atual).not.toHaveBeenCalled();
  });
});
