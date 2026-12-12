import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';

// Regressão: guards (ex.: ModuloGuard) exigem providers importados no módulo do controller.
// compile() resolve toda a injeção de dependências sem conectar ao banco.
describe('AppModule DI', () => {
  it('resolve todas as dependências', async () => {
    process.env.JWT_SECRET ??= 'a55a4a955391621c35e673e6ef0e87b9929cf8651377cd68f307fd369a5deab1';
    await expect(Test.createTestingModule({ imports: [AppModule] }).compile()).resolves.toBeDefined();
  });
});
