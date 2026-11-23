import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min, ValidateIf } from 'class-validator';
import { RecorrenciaPOP } from '@prisma/client';

export class CreatePOPCategoriaDto {
  @IsString() @IsNotEmpty() @Matches(/\S/) @MaxLength(120) nome: string;
}

export class CreatePOPListaDto {
  @IsString() @IsNotEmpty() @Matches(/\S/) @MaxLength(160) nome: string;
  @IsOptional() @IsString() @IsNotEmpty() @Matches(/\S/) descricao?: string;
  @IsOptional() @IsEnum(RecorrenciaPOP) recorrencia?: RecorrenciaPOP;
  @IsOptional() @IsBoolean() publico?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) categoriaId?: number;
  @IsArray() @ArrayMinSize(1) @Type(() => Number) @IsInt({ each: true }) @Min(1, { each: true }) templateIds: number[];
  @IsOptional() @IsArray() @Type(() => Number) @IsInt({ each: true }) @Min(1, { each: true }) colaboradorIds?: number[];
}

export class UpdatePOPListaDto {
  @IsOptional() @IsString() @IsNotEmpty() @Matches(/\S/) @MaxLength(160) nome?: string;
  @IsOptional() @ValidateIf((_o, value) => value !== null) @IsString() @IsNotEmpty() @Matches(/\S/) descricao?: string | null;
  @IsOptional() @IsEnum(RecorrenciaPOP) recorrencia?: RecorrenciaPOP;
  @IsOptional() @IsBoolean() publico?: boolean;
  @IsOptional() @ValidateIf((_o, value) => value !== null) @Type(() => Number) @IsInt() @Min(1) categoriaId?: number | null;
  @IsOptional() @IsBoolean() ativo?: boolean;
}

export class ReorderPOPListaDto {
  @IsArray() @Type(() => Number) @IsInt({ each: true }) @Min(1, { each: true }) templateIds: number[];
}

export class AlterarColaboradorPOPListaDto {
  @Type(() => Number) @IsInt() @Min(1) usuarioId: number;
}
