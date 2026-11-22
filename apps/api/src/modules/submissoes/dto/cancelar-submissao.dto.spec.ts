import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CancelarSubmissaoDto } from './cancelar-submissao.dto';

describe('CancelarSubmissaoDto', () => {
  it('aceita motivo opcional e limitado a 500 caracteres', async () => {
    await expect(validate(plainToInstance(CancelarSubmissaoDto, { motivo: '  ajuste  ' }))).resolves.toHaveLength(0);
    await expect(validate(plainToInstance(CancelarSubmissaoDto, { motivo: 'x'.repeat(501) }))).resolves.not.toHaveLength(0);
  });
});
