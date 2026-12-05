import { IsInt, Min } from 'class-validator';

export class AgendarIntervaloLembreteDto {
  @IsInt()
  @Min(1)
  pausaId: number;

  @IsInt()
  @Min(1)
  subscriptionId: number;
}
