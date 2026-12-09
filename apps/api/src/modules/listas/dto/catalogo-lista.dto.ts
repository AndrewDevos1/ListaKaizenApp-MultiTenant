import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsNumber, IsUUID, Min, ValidateNested } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { CreateListaDto } from './create-lista.dto';

export class ItemSelecionadoCatalogoDto {
  @ApiProperty({ example: 123 })
  @IsInt()
  @Min(1)
  itemId: number;

  @ApiProperty({ example: 2.5 })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  quantidadeMinima: number;
}

export class AdicionarCatalogoListaDto {
  @ApiProperty({ type: [ItemSelecionadoCatalogoDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ItemSelecionadoCatalogoDto)
  itens: ItemSelecionadoCatalogoDto[];
}

export class CriarListaComCatalogoDto extends CreateListaDto {
  @ApiProperty({ description: 'Chave UUID v4 mantida nas tentativas da mesma criação' })
  @IsUUID('4')
  chaveIdempotencia: string;

  @ApiProperty({ type: [ItemSelecionadoCatalogoDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ItemSelecionadoCatalogoDto)
  itens: ItemSelecionadoCatalogoDto[];
}
