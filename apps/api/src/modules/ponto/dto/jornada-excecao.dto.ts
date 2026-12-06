import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, Matches, MaxLength, Min, ValidateIf } from 'class-validator';

export class JornadaExcecaoDto {
  @Type(() => Number) @IsInt() @Min(1) usuarioId: number;
  @IsDateString() data: string;
  @IsBoolean() trabalha: boolean;
  @ValidateIf((x) => x.trabalha) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) entradaPrevista?: string;
  @ValidateIf((x) => x.trabalha) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) saidaPrevista?: string;
  @IsOptional() @IsEnum(['SEM_INTERVALO', 'HORARIO_PLANEJADO', 'DURACAO_FLEXIVEL']) modalidadeIntervalo?: 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL';
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) intervaloInicio?: string;
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) intervaloFim?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) intervaloMinimoMinutos?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) intervaloReferenciaMinutos?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) intervaloMaximoMinutos?: number;
  @IsString() @MaxLength(120) chaveIdempotencia: string;
}
