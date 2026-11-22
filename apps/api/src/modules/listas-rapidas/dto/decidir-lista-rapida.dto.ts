import { IsOptional, IsString } from 'class-validator';
export class DecidirListaRapidaDto { @IsOptional() @IsString() mensagemAdmin?: string; }
