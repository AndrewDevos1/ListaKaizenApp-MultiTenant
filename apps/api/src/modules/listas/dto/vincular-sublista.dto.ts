import { IsInt } from 'class-validator';

export class VincularSublistaDto {
  @IsInt()
  sublistaId: number;
}
