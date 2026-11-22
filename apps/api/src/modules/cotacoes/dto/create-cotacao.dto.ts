import { IsArray, IsInt, IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class CreateCotacaoDto {
  @ApiPropertyOptional({ example: 'Cotação semanal — hortifruti' })
  @IsString()
  @IsOptional()
  titulo?: string;

  @ApiPropertyOptional({ example: 1, description: 'Fornecedor para geração por déficit de estoque' })
  @IsInt()
  @IsOptional()
  fornecedorId?: number;

  @ApiPropertyOptional({ type: [Number], example: [1, 2] })
  @IsArray()
  @IsInt({ each: true })
  @IsOptional()
  submissaoIds?: number[];
}
