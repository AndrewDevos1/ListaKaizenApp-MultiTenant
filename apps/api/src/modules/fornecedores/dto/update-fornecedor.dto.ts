import { IsBoolean, IsOptional } from 'class-validator';
import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CreateFornecedorDto } from './create-fornecedor.dto';

/**
 * Semântica de PUT parcial: campo ausente = preservado; null/"" = limpa (campos opcionais);
 * listaIds ausente = preserva associações, [] = remove todas, array = substitui o conjunto.
 */
export class UpdateFornecedorDto extends PartialType(CreateFornecedorDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  ativo?: boolean;
}
