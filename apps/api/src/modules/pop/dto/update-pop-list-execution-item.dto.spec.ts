import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdatePOPListaExecucaoItemDto } from './update-pop-list-execution-item.dto';

describe('UpdatePOPListaExecucaoItemDto', () => {
  it('preserves omitted measurement while accepting explicit null', async () => {
    const omitted = plainToInstance(UpdatePOPListaExecucaoItemDto, { concluido: true, medicao: undefined });
    expect(omitted.medicao).toBeUndefined();
    await expect(validate(omitted)).resolves.toHaveLength(0);

    const cleared = plainToInstance(UpdatePOPListaExecucaoItemDto, { concluido: true, medicao: null });
    expect(cleared.medicao).toBeNull();
    await expect(validate(cleared)).resolves.toHaveLength(0);
  });

  it.each([true, false])('rejects boolean measurement %p', async medicao => {
    const dto = plainToInstance(UpdatePOPListaExecucaoItemDto, { concluido: true, medicao });
    await expect(validate(dto)).resolves.not.toHaveLength(0);
  });
});
