import { ApiProperty } from '@nestjs/swagger';
import { IsInt, ValidateIf } from 'class-validator';

export class AtualizarListaPaiDto {
  @ApiProperty({ example: 42, nullable: true })
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  listaPaiId!: number | null;
}
