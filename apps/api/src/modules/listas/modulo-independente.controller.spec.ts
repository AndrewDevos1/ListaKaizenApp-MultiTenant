import { GUARDS_METADATA } from '@nestjs/common/constants';
import { MODULO_KEY } from '../../common/decorators/modulo.decorator';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import { RolesGuard, TenantGuard } from '../../common/guards';
import { ListasController, AdminGruposListasController, CollaboratorListasController } from './listas.controller';
import { AdminSubmissoesController, CollaboratorSubmissoesController } from '../submissoes/submissoes.controller';
import { UsuariosController } from '../usuarios/usuarios.controller';
import { AdminConvitesController } from '../convites/convites.controller';
import { AreasController } from '../areas/areas.controller';

const controllers = [
  ListasController, AdminGruposListasController, CollaboratorListasController,
  AdminSubmissoesController, CollaboratorSubmissoesController,
  UsuariosController, AdminConvitesController, AreasController,
];

describe('Operações básicas independem do módulo Funcionários', () => {
  it.each(controllers)('%p não exige módulo, preserva guards de autorização e tenant', (controller) => {
    expect(Reflect.getMetadata(MODULO_KEY, controller)).toBeUndefined();
    const guards = Reflect.getMetadata(GUARDS_METADATA, controller) ?? [];
    expect(guards).toContain(RolesGuard);
    expect(guards).toContain(TenantGuard);
    expect(guards.length).toBeGreaterThanOrEqual(3); // AuthGuard('jwt') também permanece.
    for (const name of Object.getOwnPropertyNames(controller.prototype).filter(n => n !== 'constructor')) {
      expect(Reflect.getMetadata(MODULO_KEY, Reflect.get(controller.prototype, name))).toBeUndefined();
    }
  });

  it('mantém restrição ADMIN em contas, convites, vínculos de áreas/listas', () => {
    for (const [controller, names] of [
      [UsuariosController, ['findAll', 'criar', 'deletar']],
      [AdminConvitesController, ['gerarConvite', 'findAll', 'revogar']],
      [AreasController, ['getColaboradores', 'setColaboradores', 'getListas', 'setListas']],
      [ListasController, ['addColaborador', 'removeColaborador', 'assign']],
    ] as const) {
      for (const name of names) {
        expect(Reflect.getMetadata(ROLES_KEY, Reflect.get(controller.prototype, name))).toEqual(['ADMIN', 'SUPER_ADMIN']);
      }
    }
  });

  it('SUPER_ADMIN ainda exige restauranteId explícito em convites', () => {
    const controller = new AdminConvitesController({ findAll: jest.fn() } as any);
    expect(() => controller.findAll('SUPER_ADMIN', null)).toThrow('SUPER_ADMIN deve informar restauranteId');
  });
});
