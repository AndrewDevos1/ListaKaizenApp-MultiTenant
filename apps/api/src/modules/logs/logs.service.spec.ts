import { LogsService } from './logs.service';

it('consulta autorizada distingue operador real e usuário efetivo sem alterar autoria', async () => {
  const logs = [{ id: 1, usuarioId: 2, operatorId: 1, impersonationSessionId: 9, restauranteId: 3 }];
  const prisma = {
    appLog: { findMany: jest.fn().mockResolvedValue(logs), count: jest.fn().mockResolvedValue(1) },
    $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    restaurante: { findMany: jest.fn().mockResolvedValue([{ id: 3, nome: 'Tenant' }]) },
    usuario: { findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(
      [{ id: 1, nome: 'Operador' }, { id: 2, nome: 'Representado' }].filter(u => where.id.in.includes(u.id)),
    )) },
  };
  const result = await new LogsService(prisma as never).findAll({ restauranteId: 3 });
  expect(result.data[0]).toMatchObject({ usuarioId: 2, usuarioNome: 'Representado', operatorId: 1, operatorNome: 'Operador', impersonationSessionId: 9 });
});
