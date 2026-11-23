import { Transform } from 'class-transformer';
import { IsBoolean, IsNumber, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

const trimOrUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

const parseMedicao = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null || typeof value === 'number') return value;
  if (typeof value !== 'string' || value.trim() === '') return NaN;
  return Number(value);
};

export class UpdatePOPListaExecucaoItemDto {
  @IsBoolean() concluido: boolean;
  @IsOptional() @Transform(parseMedicao) @ValidateIf((_, value) => value !== null) @IsNumber({ allowNaN: false, allowInfinity: false }) medicao?: number | null;
  @IsOptional() @IsString() @MaxLength(30) @Transform(trimOrUndefined) unidade?: string;
  @IsOptional() @IsString() @MaxLength(1000) @Transform(trimOrUndefined) desvio?: string;
  @IsOptional() @IsString() @MaxLength(1000) @Transform(trimOrUndefined) acaoCorretiva?: string;
}
