import { IsInt, Min, ValidateIf } from 'class-validator';

export class AgendarIntervaloLembreteDto {
  @IsInt()
  @Min(1)
  pausaId: number;

  @IsInt()
  @Min(1)
  subscriptionId: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  duracaoMinutos?: number;
}
