import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ImportCsvDto {
  @ApiProperty({ description: 'CSV com cabeçalho legado nome,unidade,quantidade_atual,quantidade_minima ou moderno nome,unidade,quantidade_minima' })
  @IsString()
  @IsNotEmpty()
  texto: string;

  @IsOptional()
  @IsIn(['add', 'replace'])
  modo?: 'add' | 'replace';
}

export class CreateListaFromCsvDto extends ImportCsvDto {
  @IsString()
  @IsNotEmpty()
  nome: string;
}
