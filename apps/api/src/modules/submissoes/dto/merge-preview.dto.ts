import { ArrayMinSize, ArrayUnique, IsArray, IsInt, IsOptional, IsString, IsUUID } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class MergePreviewDto {
  @ApiProperty({ type: [Number], example: [1, 2, 3] })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayUnique()
  @IsInt({ each: true })
  submissaoIds: number[];

  @ApiPropertyOptional({ example: 'Pedido semanal — cozinha' })
  @IsString()
  @IsOptional()
  titulo?: string;

  @ApiPropertyOptional({ example: 'b9854c72-97cb-4c85-9eb0-831a0c2ddf9d' })
  @IsUUID()
  @IsOptional()
  chaveIdempotencia?: string;
}
