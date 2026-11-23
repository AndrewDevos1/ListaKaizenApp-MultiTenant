import { Transform } from 'class-transformer';
import { IsBoolean, IsNumber, IsOptional, IsString, MaxLength } from 'class-validator';

const trimOrUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

const parseMedicao = ({ value }: { value: unknown }) => {
  if (typeof value === 'string' && value.trim() === '') return NaN;
  return Number(value);
};

export class UpdatePOPListaExecucaoItemDto {
  @IsBoolean() concluido: boolean;
  @IsOptional() @Transform(parseMedicao) @IsNumber({ allowNaN: false, allowInfinity: false }) medicao?: number;
  @IsOptional() @IsString() @MaxLength(30) @Transform(trimOrUndefined) unidade?: string;
  @IsOptional() @IsString() @MaxLength(1000) @Transform(trimOrUndefined) desvio?: string;
  @IsOptional() @IsString() @MaxLength(1000) @Transform(trimOrUndefined) acaoCorretiva?: string;
}
