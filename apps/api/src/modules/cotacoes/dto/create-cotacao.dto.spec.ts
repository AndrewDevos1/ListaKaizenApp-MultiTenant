import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateCotacaoDto } from './create-cotacao.dto';

describe('CreateCotacaoDto', () => {
  it('rejeita fornecedorId zero com 400', async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });

    await expect(pipe.transform({ fornecedorId: 0 }, { type: 'body', metatype: CreateCotacaoDto })).rejects.toBeInstanceOf(BadRequestException);
  });
});
