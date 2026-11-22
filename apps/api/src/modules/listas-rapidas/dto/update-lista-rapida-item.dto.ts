import { IsIn, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export const PRIORIDADES_LISTA_RAPIDA = ['baixa', 'prevencao', 'normal', 'alta', 'urgente'] as const;

export class UpdateListaRapidaItemDto {
  @IsOptional()
  @IsString()
  nome?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  quantidade?: number;

  @IsOptional()
  @IsString()
  unidade?: string;

  @IsOptional()
  @IsInt()
  itemId?: number;

  @IsOptional()
  @IsIn(PRIORIDADES_LISTA_RAPIDA)
  prioridade?: (typeof PRIORIDADES_LISTA_RAPIDA)[number];

  @IsOptional()
  @IsString()
  observacao?: string;
}
