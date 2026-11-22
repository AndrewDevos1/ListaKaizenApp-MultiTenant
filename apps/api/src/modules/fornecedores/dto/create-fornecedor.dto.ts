import { ArrayMaxSize, ArrayUnique, IsArray, IsEmail, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Campos de texto opcionais: ausente preserva (update), null ou "" limpa. */
export const opcionalVazio = (v: unknown) => v !== null && v !== undefined && v !== '';

export class CreateFornecedorDto {
  @ApiProperty({ example: 'Distribuidora Silva' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @Transform(trim)
  nome: string;

  @ApiPropertyOptional({ example: '12.345.678/0001-90' })
  @ValidateIf((_o, v) => opcionalVazio(v))
  @IsString()
  @MaxLength(30)
  @Transform(trim)
  @IsOptional()
  cnpj?: string | null;

  @ApiPropertyOptional({ example: '(11) 98765-4321' })
  @ValidateIf((_o, v) => opcionalVazio(v))
  @IsString()
  @MaxLength(40)
  @Transform(trim)
  @IsOptional()
  telefone?: string | null;

  @ApiPropertyOptional({ example: 'contato@distribuidorasilva.com.br' })
  @ValidateIf((_o, v) => opcionalVazio(v))
  @IsEmail()
  @MaxLength(200)
  @Transform(trim)
  @IsOptional()
  email?: string | null;

  @ApiPropertyOptional({ example: '(11) 3333-4444' })
  @ValidateIf((_o, v) => opcionalVazio(v))
  @IsString()
  @MaxLength(200)
  @Transform(trim)
  @IsOptional()
  contato?: string | null;

  @ApiPropertyOptional({ example: 'WhatsApp' })
  @ValidateIf((_o, v) => opcionalVazio(v))
  @IsString()
  @MaxLength(60)
  @Transform(trim)
  @IsOptional()
  meioEnvio?: string | null;

  @ApiPropertyOptional({ example: 'Maria' })
  @ValidateIf((_o, v) => opcionalVazio(v))
  @IsString()
  @MaxLength(120)
  @Transform(trim)
  @IsOptional()
  responsavel?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => opcionalVazio(v))
  @IsString()
  @MaxLength(1000)
  @IsOptional()
  observacao?: string | null;

  @ApiPropertyOptional({ type: [Number], description: 'Listas do mesmo restaurante associadas ao fornecedor' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  listaIds?: number[];
}
