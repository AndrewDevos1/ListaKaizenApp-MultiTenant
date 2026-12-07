import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';

enum ModalidadeIntervaloDto { SEM_INTERVALO = 'SEM_INTERVALO', HORARIO_PLANEJADO = 'HORARIO_PLANEJADO', DURACAO_FLEXIVEL = 'DURACAO_FLEXIVEL' }

class DiaModeloJornadaDto {
  @IsInt() @Min(0) diaSemana: number;
  @IsBoolean() trabalha: boolean;
  @IsOptional() @Matches(/^\d{2}:\d{2}$/) entradaPrevista?: string;
  @IsOptional() @Matches(/^\d{2}:\d{2}$/) saidaPrevista?: string;
  @IsOptional() @Matches(/^\d{2}:\d{2}$/) intervaloInicio?: string;
  @IsOptional() @Matches(/^\d{2}:\d{2}$/) intervaloFim?: string;
  @IsOptional() @IsEnum(ModalidadeIntervaloDto) modalidadeIntervalo?: 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL';
  @IsOptional() @IsInt() @Min(1) intervaloMinimoMinutos?: number;
  @IsOptional() @IsInt() @Min(1) intervaloReferenciaMinutos?: number;
  @IsOptional() @IsInt() @Min(1) intervaloMaximoMinutos?: number;
}
export class CriarModeloJornadaDto {
  @IsString() @MaxLength(120) nome: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(7) @ValidateNested({ each: true }) @Type(() => DiaModeloJornadaDto) dias: DiaModeloJornadaDto[];
}
export class AtribuirModeloJornadaDto {
  @IsOptional() @IsBoolean() substituirVigente?: boolean;
  @Type(() => Number) @IsInt() @Min(1) modeloId: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @Type(() => Number) @IsInt({ each: true }) @Min(1, { each: true }) usuarioIds: number[];
  @IsDateString() vigenciaInicio: string;
  @IsOptional() @IsDateString() vigenciaFim?: string;
  @IsString() @MaxLength(120) chaveIdempotencia: string;
}
