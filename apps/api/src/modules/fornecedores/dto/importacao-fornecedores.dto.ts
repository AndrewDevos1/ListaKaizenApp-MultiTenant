import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';

export class PreviewImportacaoFornecedoresDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2_000_000)
  conteudo: string;
}

export class ConfirmarImportacaoFornecedoresDto {
  @IsUUID()
  token: string;
}
