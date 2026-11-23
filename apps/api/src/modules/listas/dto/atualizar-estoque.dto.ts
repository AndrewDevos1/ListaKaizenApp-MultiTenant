import { IsInt, IsNumber, Min, ValidateNested, IsArray, ArrayMinSize, IsOptional } from 'class-validator';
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

  @ApiProperty({ example: 5.5, required: false, description: 'Saldo lido antes da edição; conflito se mudou.' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  quantidadeEsperada?: number;
}

export class AtualizarEstoqueDto {
  @ApiProperty({ type: [AtualizarEstoqueItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AtualizarEstoqueItemDto)
  itens: AtualizarEstoqueItemDto[];
}
