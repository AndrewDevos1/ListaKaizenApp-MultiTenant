import { IsIn, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { PRIORIDADES_LISTA_RAPIDA } from './update-lista-rapida-item.dto';

export class AddItemListaRapidaDto {
  @IsString()
  nome: string;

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
