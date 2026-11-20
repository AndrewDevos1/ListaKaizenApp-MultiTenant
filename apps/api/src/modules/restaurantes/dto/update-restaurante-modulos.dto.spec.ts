import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { UpdateRestauranteModulosDto } from './update-restaurante-modulos.dto';

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });

describe('UpdateRestauranteModulosDto', () => {
  it('aceita somente flags conhecidas, incluindo catálogo de fornecedor', async () => {
    await expect(pipe.transform({ moduloCatalogoFornecedor: true }, { type: 'body', metatype: UpdateRestauranteModulosDto }))
      .resolves.toMatchObject({ moduloCatalogoFornecedor: true });
    await expect(pipe.transform({ moduloInvalido: true }, { type: 'body', metatype: UpdateRestauranteModulosDto }))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});
