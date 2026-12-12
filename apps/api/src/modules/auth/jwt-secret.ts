import { ConfigService } from '@nestjs/config';

export function jwtSecret(config: ConfigService): string {
  const secret = config.get<string>('JWT_SECRET');
  // ponytail: formato hexadecimal comprova tamanho, não aleatoriedade; gere com CSPRNG no provisionamento.
  if (!secret || !/^[0-9a-fA-F]{64}$/.test(secret) || /^(.{1,32})\1+$/.test(secret)) {
    throw new Error('JWT_SECRET deve ser explicitamente configurado com 32 bytes aleatórios em hexadecimal (64 caracteres)');
  }
  return secret;
}
