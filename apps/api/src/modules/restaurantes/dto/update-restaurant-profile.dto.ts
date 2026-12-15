import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class UpdateRestaurantProfileDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120)
  nome?: string;

  @IsOptional() @IsString() @MaxLength(120)
  tipoEstabelecimento?: string;

  @IsOptional() @IsInt() @Min(0) @Max(1000000)
  quantidadeFuncionarios?: number;

  @IsOptional() @IsString() @Matches(/^\d{5}-?\d{3}$/)
  @Transform(({ value }) => typeof value === 'string' ? value.replace('-', '') : value)
  cep?: string;

  @IsOptional() @IsString() @MaxLength(200)
  rua?: string;

  @IsOptional() @IsString() @MaxLength(30)
  numero?: string;

  @IsOptional() @IsString() @MaxLength(120)
  complemento?: string;

  @IsOptional() @IsString() @MaxLength(120)
  bairro?: string;

  @IsOptional() @IsString() @MaxLength(120)
  cidade?: string;

  @IsOptional() @IsString() @Matches(/^[A-Z]{2}$/)
  @Transform(({ value }) => typeof value === 'string' ? value.toUpperCase() : value)
  uf?: string;
}
