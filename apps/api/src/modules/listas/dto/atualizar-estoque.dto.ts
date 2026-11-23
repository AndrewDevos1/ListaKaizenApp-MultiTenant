import { IsInt, IsNumber, Min, ValidateNested, IsArray, ArrayMinSize } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

export class AtualizarEstoqueItemDto {
  @ApiProperty({ example: 1, description: 'ID do ListaItemRef' })
  @IsInt()
  itemRefId: number;

  @ApiProperty({ example: 5.5 })
  @IsNumber()
  @Min(0)
  quantidadeAtual: number;
}

export class AtualizarEstoqueDto {
  @ApiProperty({ type: [AtualizarEstoqueItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AtualizarEstoqueItemDto)
  itens: AtualizarEstoqueItemDto[];
}
