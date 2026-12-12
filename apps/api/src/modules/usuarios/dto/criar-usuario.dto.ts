import { IsEmail, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { MaxBcryptBytes } from './alterar-senha.dto';

export class CriarUsuarioDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  nome: string;

  @ApiProperty()
  @IsEmail()
  email: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  username?: string;

  @ApiProperty()
  @IsString()
  @MinLength(6)
  @MaxBcryptBytes()
  senha: string;

  @ApiPropertyOptional({ enum: UserRole, default: UserRole.COLLABORATOR })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;
}
