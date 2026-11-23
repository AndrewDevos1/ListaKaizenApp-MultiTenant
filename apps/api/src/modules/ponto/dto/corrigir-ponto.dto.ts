import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { TipoPonto } from '@prisma/client';

export class CorrigirPontoDto {
  @Type(() => Number) @IsInt() @Min(1) versao: number;
  @IsString() @Matches(/\S/) @MaxLength(255) motivo: string;
  @IsOptional() @IsEnum(TipoPonto) tipo?: TipoPonto;
  @IsOptional() @IsDateString() @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/) registradoEm?: string;
}

export class InserirPontoDto {
  @Type(() => Number) @IsInt() @Min(1) usuarioId: number;
  @IsString() @Matches(/\S/) @MaxLength(255) motivo: string;
  @IsEnum(TipoPonto) tipo: TipoPonto;
  @IsDateString() @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/) registradoEm: string;
}
