import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Equals, IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class RegisterRestaurantDto {
  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nome: string;

  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty()
  @IsString()
  @MinLength(6)
  @MaxLength(72)
  senha: string;

  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  restauranteNome: string;

  @ApiProperty()
  @IsString()
  @MaxLength(32)
  telefone: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9_.-]{3,40}$/)
  username?: string;

  @ApiProperty()
  @Equals(true)
  acceptedTerms: boolean;

  @ApiProperty()
  @Equals('2026-12-13-draft-1')
  termsVersion: string;

  @ApiProperty()
  @Equals('2026-12-13-draft-1')
  privacyVersion: string;
}
