import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { AuthModule } from './auth.module';
import { JwtStrategy } from './strategies/jwt.strategy';
import { PrismaService } from '../../prisma/prisma.service';
import { PrismaModule } from '../../prisma/prisma.module';

const secret = 'a55a4a955391621c35e673e6ef0e87b9929cf8651377cd68f307fd369a5deab1'; // Apenas dado sintético.

async function compile(value: unknown) {
  return Test.createTestingModule({ imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), PrismaModule, AuthModule] })
    .overrideProvider(ConfigService).useValue({ get: (key: string, fallback?: unknown) => key === 'JWT_SECRET' ? value : fallback })
    .overrideProvider(PrismaService).useValue({ usuario: { findUnique: async () => ({ id: 2, email: 'teste@example.invalid', nome: 'Teste', role: 'COLLABORATOR', restauranteId: 1, ativo: true, aprovado: true, credentialVersion: 0 }) } })
    .compile();
}

describe('JWT_SECRET na inicialização', () => {
  it.each([undefined, '', '   ', 'dev-secret-change-me', 'your-super-secret-key-change-in-production', 'a'.repeat(64)])
    ('recusa configuração ausente, fraca ou de exemplo (%j)', async value => {
      await expect(compile(value)).rejects.toThrow(/JWT_SECRET/);
    });

  it('aceita segredo sintético forte fora do formato hexadecimal sem mudar a assinatura', async () => {
    const configured = 'synthetic_Long-Secret+For.JWT_Compatibility.2026!';
    const module = await compile(configured);
    const token = module.get(JwtService).sign({ sub: 2 });
    expect(module.get(JwtService).verify(token)).toMatchObject({ sub: 2 });
  });

  it('assina e autentica um token com a mesma chave sintética', async () => {
    const module = await compile(secret);
    const token = module.get(JwtService).sign({ sub: 2, email: 'teste@example.invalid', role: 'COLLABORATOR', restauranteId: 1, credentialVersion: 0 });
    const strategy = module.get(JwtStrategy);
    const success = jest.fn();
    const fail = jest.fn();
    const error = jest.fn();
    Object.assign(strategy, { success, fail, error });
    strategy.authenticate({ headers: { authorization: `Bearer ${token}` } } as any);
    await new Promise(resolve => setImmediate(resolve));
    expect(error).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
    expect(success).toHaveBeenCalledWith(expect.objectContaining({ id: 2, email: 'teste@example.invalid' }), undefined);
    success.mockClear();
    const [header, payload, signature] = token.split('.');
    const altered = `${header}.${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    strategy.authenticate({ headers: { authorization: `Bearer ${altered}` } } as any);
    await new Promise(resolve => setImmediate(resolve));
    expect(success).not.toHaveBeenCalled();
    expect(fail).toHaveBeenCalled();
  });
});
