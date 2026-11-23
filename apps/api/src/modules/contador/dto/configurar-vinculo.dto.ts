import { ArrayUnique, IsArray, IsIn, IsInt, IsNotEmpty } from 'class-validator';
import { ContadorPermissao } from '@prisma/client';

const PERMISSOES_PORTAL: ContadorPermissao[] = [ContadorPermissao.PONTO, ContadorPermissao.DOCUMENTOS];

export class ConfigurarVinculoDto {
  @IsInt()
  @IsNotEmpty()
  contadorId!: number;

  @IsInt()
  @IsNotEmpty()
  funcionarioId!: number;

  @IsArray()
  @ArrayUnique()
  @IsIn(PERMISSOES_PORTAL, { each: true })
  permissoes!: ContadorPermissao[];
}
