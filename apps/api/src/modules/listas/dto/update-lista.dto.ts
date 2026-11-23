import { PartialType, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, ValidateIf } from 'class-validator';
import { CreateListaDto } from './create-lista.dto';

export class UpdateListaDto extends PartialType(CreateListaDto) {
  @ApiPropertyOptional({ example: 42, nullable: true })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  listaPaiId?: number | null;
}
