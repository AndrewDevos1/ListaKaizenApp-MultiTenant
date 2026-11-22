import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { PRIORIDADES_LISTA_RAPIDA } from './update-lista-rapida-item.dto';

export class CreateListaRapidaItemDto {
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

export class CreateListaRapidaDto {
  @IsString()
  nome: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateListaRapidaItemDto)
  itens?: CreateListaRapidaItemDto[];
}
