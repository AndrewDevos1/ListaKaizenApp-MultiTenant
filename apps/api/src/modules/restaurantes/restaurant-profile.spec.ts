import { ForbiddenException, ValidationPipe } from '@nestjs/common';
import { RestaurantesController } from './restaurantes.controller';
import { RestaurantesService } from './restaurantes.service';
import { UpdateRestaurantProfileDto } from './dto/update-restaurant-profile.dto';

const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
const meta = { type: 'body' as const, metatype: UpdateRestaurantProfileDto };

it('accepts partial profile, normalizes CEP/UF; rejects privileged and invalid values', async () => {
  const valid = await pipe.transform({ cep: '01310-100', uf: 'sp', quantidadeFuncionarios: 0 }, meta);
  expect(valid).toMatchObject({ cep: '01310100', uf: 'SP', quantidadeFuncionarios: 0 });
  for (const invalid of [{ ownerUserId: 2 }, { ativo: false }, { quantidadeFuncionarios: -1 }, { cep: 'unknown' }]) {
    await expect(pipe.transform(invalid, meta)).rejects.toThrow();
  }
});

it('clears optional profile values explicitly', async () => {
  const valid = await pipe.transform({ cep: null, uf: null, quantidadeFuncionarios: null, cidade: null }, meta);
  expect(valid).toMatchObject({ cep: null, uf: null, quantidadeFuncionarios: null, cidade: null });
  const prisma = { restaurante: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue({ id: 7 }) } };
  await new RestaurantesService(prisma as any).updateProfile(7, valid);
  expect(prisma.restaurante.updateMany).toHaveBeenCalledWith({ where: { id: 7 }, data: valid });
});

it('scopes reads and writes to the caller tenant without exposing owner contact', async () => {
  const prisma = { restaurante: {
    findUnique: jest.fn().mockResolvedValue({ id: 7, nome: 'Casa', uf: null }),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
  } };
  const service = new RestaurantesService(prisma as any);
  const controller = new RestaurantesController(service);
  expect(() => controller.getProfile(null)).toThrow(ForbiddenException);
  expect(() => controller.getProfile(7, true)).toThrow(ForbiddenException);
  expect(() => controller.updateProfile(7, { nome: 'Other' }, true)).toThrow(ForbiddenException);
  expect(prisma.restaurante.findUnique).not.toHaveBeenCalled();
  await controller.updateProfile(7, { cidade: 'Recife' });
  expect(prisma.restaurante.updateMany).toHaveBeenCalledWith({ where: { id: 7 }, data: { cidade: 'Recife' } });
  expect(prisma.restaurante.findUnique).toHaveBeenCalledWith({ where: { id: 7 }, select: expect.not.objectContaining({ owner: expect.anything() }) });
});
