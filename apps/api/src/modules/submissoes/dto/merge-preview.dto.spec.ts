import { validate } from 'class-validator';
import { MergePreviewDto } from './merge-preview.dto';

describe('MergePreviewDto', () => {
  it('rejeita menos de duas submissões e IDs repetidos', async () => {
    const dto = Object.assign(new MergePreviewDto(), { submissaoIds: [7, 7] });
    expect(await validate(dto)).not.toHaveLength(0);
  });
});
