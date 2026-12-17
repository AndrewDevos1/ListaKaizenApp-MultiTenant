import { IsNotEmpty, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({ example: 'joao@email.com', description: 'E-mail ou username' })
  @IsString()
  @IsNotEmpty()
  email: string; // Compatibilidade de payload: aceita e-mail ou username.

  @ApiProperty({ example: 'senha123' })
  @IsString()
  @IsNotEmpty()
  senha: string;

}
