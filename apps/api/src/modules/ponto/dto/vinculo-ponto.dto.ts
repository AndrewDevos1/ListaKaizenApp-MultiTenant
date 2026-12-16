import { IsDateString, IsInt, Matches, Min, ValidateIf } from 'class-validator';

export class VinculoPontoDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  admissao: string;

  @ValidateIf((_, valor) => valor !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  encerramento: string | null;

  @IsInt()
  @Min(0)
  versao: number;
}
