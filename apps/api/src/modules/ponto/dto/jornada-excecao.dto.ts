import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsInt, IsString, Matches, MaxLength, Min, ValidateIf } from 'class-validator';

export class JornadaExcecaoDto {
  @Type(() => Number) @IsInt() @Min(1) usuarioId: number;
  @IsDateString() data: string;
  @IsBoolean() trabalha: boolean;
  @ValidateIf((x) => x.trabalha) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) entradaPrevista?: string;
  @ValidateIf((x) => x.trabalha) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) saidaPrevista?: string;
  @IsString() @MaxLength(120) chaveIdempotencia: string;
}
