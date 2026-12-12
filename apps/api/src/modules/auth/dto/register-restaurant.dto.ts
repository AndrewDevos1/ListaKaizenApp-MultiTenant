import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class RegisterRestaurantDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nome: string;

  @ApiProperty()
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty()
  @IsString()
  @MinLength(6)
  @MaxLength(72)
  senha: string;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  restauranteNome: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @Matches(/^(?:\d{14}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/)
  cnpj?: string;
}
