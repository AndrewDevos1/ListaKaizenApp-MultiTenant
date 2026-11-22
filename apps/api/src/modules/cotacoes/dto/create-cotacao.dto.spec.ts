import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateCotacaoDto } from './create-cotacao.dto';

describe('CreateCotacaoDto', () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });

  it('aceita fornecedorId explicitamente undefined para fluxo legado', async () => {
    const dto = await pipe.transform({ fornecedorId: undefined }, { type: 'body', metatype: CreateCotacaoDto });

    expect(dto.fornecedorId).toBeUndefined();
  });

  it('rejeita fornecedorId nulo com 400', async () => {
    await expect(pipe.transform({ fornecedorId: null }, { type: 'body', metatype: CreateCotacaoDto })).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each(['0', '1'])('rejeita fornecedorId string %s sem conversão implícita', async (fornecedorId) => {
    await expect(pipe.transform({ fornecedorId }, { type: 'body', metatype: CreateCotacaoDto })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejeita fornecedorId zero com 400', async () => {
    await expect(pipe.transform({ fornecedorId: 0 }, { type: 'body', metatype: CreateCotacaoDto })).rejects.toBeInstanceOf(BadRequestException);
  });
});
