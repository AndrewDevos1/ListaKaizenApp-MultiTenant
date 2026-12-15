import { IsString, MinLength, ValidateBy } from 'class-validator';

export const MaxBcryptBytes = () => ValidateBy({
  name: 'maxBcryptBytes',
  validator: {
    validate: (value: unknown) => typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= 72,
    defaultMessage: () => 'Senha deve ter no máximo 72 bytes UTF-8',
  },
});
import { ApiProperty } from '@nestjs/swagger';

export class AlterarSenhaDto {
  @ApiProperty()
  @IsString()
  @MinLength(6)
  @MaxBcryptBytes()
  novaSenha: string;
}
