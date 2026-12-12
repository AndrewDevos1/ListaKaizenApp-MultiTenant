import { ConfigService } from '@nestjs/config';
import { Buffer } from 'buffer';

export function jwtSecret(config: ConfigService): string {
  const secret = config.get<string>('JWT_SECRET');
  // ponytail: tamanho/formato não comprovam entropia; validar origem CSPRNG no provisionamento.
  if (typeof secret !== 'string' || secret !== secret.trim() || Buffer.byteLength(secret, 'utf8') < 32 ||
      ['dev-secret-change-me', 'your-super-secret-key-change-in-production'].includes(secret) ||
      /^(.{1,32})\1+$/.test(secret)) {
    throw new Error('JWT_SECRET deve ser explicitamente configurado com pelo menos 32 bytes gerados aleatoriamente');
  }
  return secret;
}
