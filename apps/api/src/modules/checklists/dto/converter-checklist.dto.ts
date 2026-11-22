import { Type } from 'class-transformer';
import { IsArray, IsInt, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';

class QuantidadeChecklistDto {
  @IsInt()
  listaRapidaItemId!: number;

  @IsNumber()
  @Min(0)
  quantidade!: number;
}
import { ApiPropertyOptional } from '@nestjs/swagger';

export class ConverterChecklistDto {
  @ApiPropertyOptional({ example: 'Compra semanal' })
  @IsOptional()
  @IsString()
  nome?: string;

  @ApiPropertyOptional({ example: 'Até sexta' })
  @IsOptional()
  @IsString()
  observacoes?: string;

  @ApiPropertyOptional({ type: [QuantidadeChecklistDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuantidadeChecklistDto)
  quantidades?: QuantidadeChecklistDto[];
}
