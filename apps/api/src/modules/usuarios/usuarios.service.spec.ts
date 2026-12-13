import * as bcrypt from 'bcrypt';
import { validateSync } from 'class-validator';
import { AlterarSenhaDto } from './dto/alterar-senha.dto';
import { CriarUsuarioDto } from './dto/criar-usuario.dto';
import { Prisma } from '@prisma/client';
import { UsuariosService } from './usuarios.service';

const operator = { role: 'ADMIN', restauranteId: 3 } as any;

describe('Password DTO byte limit', () => {
  it.each([AlterarSenhaDto, CriarUsuarioDto])('%s rejects UTF-8 passwords over 72 bytes', (Dto) => {
    const dto = Object.assign(new Dto(), { novaSenha: 'é'.repeat(37), senha: 'é'.repeat(37), nome: 'Nome', email: 'a@example.com' });
    expect(validateSync(dto).some(error => ['novaSenha', 'senha'].includes(error.property))).toBe(true);
  });
});

describe('UsuariosService.criar identifiers', () => {
  const dto = { nome: 'Teste', email: 'Admin@Example.test', username: 'Staff', senha: 'segredo forte' };

  it.each([
    ['email em username', 'admin@example.TEST'],
    ['username em email', 'STAFF'],
    ['username em username', 'staff'],
  ])('rejeita %s sem criar conta', async (_, existingIdentifier) => {
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      usuario: { findFirst: jest.fn().mockResolvedValue({ email: existingIdentifier }), create: jest.fn() },
    };
    const prisma = { usuario: { findUnique: jest.fn().mockResolvedValue(null) }, $transaction: jest.fn((fn: (transaction: any) => Promise<unknown>) => fn(tx)) };
    const service = new UsuariosService(prisma as any);
    await expect(service.criar(3, dto, operator)).rejects.toThrow('já cadastrado');
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.usuario.findFirst).toHaveBeenCalledWith({ where: { OR: [
      { email: { equals: dto.email, mode: 'insensitive' } },
      { username: { equals: dto.email, mode: 'insensitive' } },
      { email: { equals: dto.username, mode: 'insensitive' } },
      { username: { equals: dto.username, mode: 'insensitive' } },
    ] } });
    expect(tx.usuario.create).not.toHaveBeenCalled();
  });

  it('reserva identificadores normalizados em ordem estável antes de consultar e criar', async () => {
    const events: string[] = [];
    const tx = {
      $executeRaw: jest.fn(async (strings: TemplateStringsArray, identifier: string) => {
        expect(strings.join('?')).toContain('pg_advisory_xact_lock(hashtextextended(?, 0))');
        events.push(`lock:${identifier}`);
      }),
      usuario: {
        findFirst: jest.fn(async () => { events.push('lookup'); return null; }),
        create: jest.fn(async ({ data }: any) => { events.push('create'); return data; }),
      },
    };
    const service = new UsuariosService({ usuario: { findUnique: jest.fn().mockResolvedValue(null) }, $transaction: (fn: (transaction: any) => Promise<unknown>) => fn(tx) } as any);
    const result = await service.criar(3, dto, operator);
    expect(events).toEqual(['lock:admin@example.test', 'lock:staff', 'lookup', 'create']);
    expect(result).toMatchObject({ email: dto.email, username: dto.username, role: 'COLLABORATOR', restauranteId: 3 });
  });
});

describe('UsuariosService.update username', () => {
  const target = { id: 7, restauranteId: 3, role: 'COLLABORATOR', username: 'Legado' };
  const setup = (existing: unknown = null, count = 1) => {
    const events: string[] = [];
    const tx = {
      $executeRaw: jest.fn(async (strings: TemplateStringsArray, identifier: string) => {
        expect(strings.join('?')).toContain('pg_advisory_xact_lock(hashtextextended(?, 0))');
        events.push(`lock:${identifier}`);
      }),
      usuario: {
        findFirst: jest.fn(async (args: any) => {
          events.push('lookup');
          return args.where.OR ? existing : target;
        }),
        updateMany: jest.fn(async () => { events.push('write'); return { count }; }),
      },
    };
    const prisma = {
      usuario: { findFirst: jest.fn().mockResolvedValue(target), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      $transaction: jest.fn((fn: (client: any) => Promise<unknown>) => fn(tx)),
    };
    return { service: new UsuariosService(prisma as any), prisma, tx, events };
  };

  it.each(['email', 'username'] as const)('rejeita colisão global com %s antes de gravar', async (field) => {
    const { service, tx, events } = setup({ id: 8, [field]: 'STAFF' });
    await expect(service.update(7, 3, { username: 'Staff' }, operator)).rejects.toThrow('Identificador já cadastrado');
    expect(tx.usuario.findFirst).toHaveBeenCalledWith({ where: { id: { not: 7 }, OR: [
      { email: { equals: 'Staff', mode: 'insensitive' } },
      { username: { equals: 'Staff', mode: 'insensitive' } },
    ] } });
    expect(events).toEqual(['lock:staff', 'lookup']);
    expect(tx.usuario.updateMany).not.toHaveBeenCalled();
  });

  it('reserva username normalizado e preserva valor exato legado no guardedUpdate transacional', async () => {
    const { service, prisma, tx, events } = setup();
    await service.update(7, 3, { username: 'Staff', nome: 'Novo' }, operator);
    expect(events).toEqual(['lock:staff', 'lookup', 'write', 'lookup']);
    expect(tx.usuario.updateMany).toHaveBeenCalledWith({ where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' }, data: { username: 'Staff', nome: 'Novo' } });
    expect(prisma.usuario.updateMany).not.toHaveBeenCalled();
    expect(tx.usuario.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' } }));
  });

  it('mantém predicado guardedUpdate quando role muda entre leitura e gravação', async () => {
    const { service, tx } = setup(null, 0);
    await expect(service.update(7, 3, { username: 'Staff' }, operator)).rejects.toThrow('Usuário alterado');
    expect(tx.usuario.updateMany).toHaveBeenCalledWith({ where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' }, data: { username: 'Staff' } });
  });

  it('não usa locks para atualização sem username', async () => {
    const { service, prisma } = setup();
    prisma.usuario.findFirst.mockResolvedValueOnce(target).mockResolvedValueOnce(target);
    await service.update(7, 3, { nome: 'Novo' }, operator);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.usuario.updateMany).toHaveBeenCalledWith({ where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' }, data: { nome: 'Novo' } });
  });
});

describe('UsuariosService.deletar', () => {
  const usuario = { id: 7, restauranteId: 3, role: 'COLLABORATOR' };

  it('desativa ao receber restrição referencial, preservando histórico', async () => {
    const prisma = {
      usuario: {
        findFirst: jest.fn().mockResolvedValue(usuario),
        deleteMany: jest.fn().mockRejectedValue(new Prisma.PrismaClientKnownRequestError('fk', { code: 'P2003', clientVersion: 'test' })),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const service = new UsuariosService(prisma as any);

    await expect(service.deletar(7, 3, operator)).resolves.toEqual({
      message: 'Usuário possui histórico e foi desativado.',
      desativado: true,
    });
    expect(prisma.usuario.updateMany).toHaveBeenCalledWith({
      where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' },
      data: { ativo: false },
    });
  });

  it('rejects protected users without deleting or deactivating', async () => {
    const prisma = {
      usuario: {
        findFirst: jest.fn().mockResolvedValue({ ...usuario, role: 'SUPER_ADMIN' }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        updateMany: jest.fn(),
      },
    };
    const service = new UsuariosService(prisma as any);

    await expect(service.deletar(7, 3, operator)).rejects.toThrow('Operação administrativa não autorizada');
    expect(prisma.usuario.deleteMany).not.toHaveBeenCalled();
    expect(prisma.usuario.updateMany).not.toHaveBeenCalled();
  });
});

describe('UsuariosService credential mutations', () => {
  const makeService = () => {
    const tx = {
      usuario: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      credentialToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      impersonationSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      usuario: { findFirst: jest.fn().mockResolvedValue({ id: 7, role: 'COLLABORATOR' }), update: jest.fn() },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    return { prisma, tx, service: new UsuariosService(prisma as any) };
  };

  it.each(['alterarSenha', 'resetarSenha'] as const)('%s rotates credentials and revokes pending tokens/sessions atomically', async (method) => {
    const { prisma, tx, service } = makeService();
    if (method === 'alterarSenha') await service.alterarSenha(7, 3, { novaSenha: 'segredo forte' }, operator);
    else await service.resetarSenha(7, 3, operator);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.usuario.update).not.toHaveBeenCalled();
    expect(tx.usuario.updateMany).toHaveBeenCalledWith({ where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' }, data: { senha: expect.any(String), credentialVersion: { increment: 1 } } });
    expect(tx.credentialToken.updateMany).toHaveBeenCalledWith({ where: { userId: 7, consumedAt: null }, data: { consumedAt: expect.any(Date) } });
    expect(tx.impersonationSession.updateMany).toHaveBeenCalledWith({ where: { OR: [{ operatorId: 7 }, { targetUserId: 7 }], endedAt: null, revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });

  it('rejects direct admin email changes without mutating user', async () => {
    const { prisma, service } = makeService();
    await expect(service.update(7, 3, { email: 'replacement@example.com' }, operator)).rejects.toThrow();
    expect(prisma.usuario.update).not.toHaveBeenCalled();
  });
});

describe('UsuariosService.resetarSenha', () => {
  it('hashes one cryptographically generated temporary password', async () => {
    const tx = {
      usuario: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      credentialToken: { updateMany: jest.fn() },
      impersonationSession: { updateMany: jest.fn() },
    };
    const prisma = {
      usuario: { findFirst: jest.fn().mockResolvedValue({ id: 7, role: 'COLLABORATOR' }) },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    const service = new UsuariosService(prisma as any);

    const { novaSenha } = await service.resetarSenha(7, 3, operator);

    expect(novaSenha).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(await bcrypt.compare(novaSenha, tx.usuario.updateMany.mock.calls[0][0].data.senha)).toBe(true);
  });
});


describe('UsuariosService concorrência', () => {
  it.each(['aprovar', 'desativar', 'update', 'updateRole', 'alterarSenha', 'resetarSenha', 'deletar'] as const)(
    '%s não persiste alteração quando role ou tenant muda depois da leitura', async (operation) => {
      for (const change of [{ role: 'SUPER_ADMIN' }, { restauranteId: 4 }]) {
        const stored = { id: 7, restauranteId: 3, role: 'COLLABORATOR', nome: 'Original', ativo: true, aprovado: false, senha: 'original' };
        const apply = (args: any, remove = false) => {
          const where = args.where;
          const matchRole = !where.role || (typeof where.role === 'string' ? where.role === stored.role : where.role.not !== stored.role);
          if (where.id !== stored.id || where.restauranteId !== stored.restauranteId || !matchRole) return { count: 0 };
          if (remove) stored.ativo = false;
          else Object.assign(stored, args.data);
          return { count: 1 };
        };
        const usuario = {
          findFirst: jest.fn().mockImplementation(async () => { const snapshot = { ...stored }; Object.assign(stored, change); return snapshot; }),
          update: jest.fn().mockImplementation(async (args) => { Object.assign(stored, args.data); return { ...stored }; }),
          updateMany: jest.fn().mockImplementation(async (args) => apply(args)),
          deleteMany: jest.fn().mockImplementation(async (args) => apply(args, true)),
        };
        const tx = { usuario, credentialToken: { updateMany: jest.fn() }, impersonationSession: { updateMany: jest.fn() } };
        const service = new UsuariosService({ usuario, $transaction: async (fn: any) => fn(tx) } as any);
        const run = operation === 'update' ? service.update(7, 3, { nome: 'Alterado' }, operator)
          : operation === 'updateRole' ? service.updateRole(7, 3, { role: 'ADMIN' as any }, operator)
          : operation === 'alterarSenha' ? service.alterarSenha(7, 3, { novaSenha: 'nova senha' }, operator)
          : service[operation](7, 3, operator);
        await expect(run).rejects.toThrow();
        expect(stored).toEqual({ id: 7, ...change, restauranteId: change.restauranteId ?? 3,
          role: change.role ?? 'COLLABORATOR', nome: 'Original', ativo: true, aprovado: false, senha: 'original' });
        expect(tx.credentialToken.updateMany).not.toHaveBeenCalled();
        expect(tx.impersonationSession.updateMany).not.toHaveBeenCalled();
      }
    },
  );
});

describe('UsuariosService authorization', () => {
  const admin = { id: 1, role: 'ADMIN', restauranteId: 3, impersonating: false } as const;
  const support = { id: 2, role: 'SUPER_ADMIN', restauranteId: null, impersonating: false } as const;
  const makeService = (role = 'COLLABORATOR', tenant = 3) => {
    const usuario = { findFirst: jest.fn().mockResolvedValue({ id: 7, role, restauranteId: tenant }),
      findUnique: jest.fn().mockResolvedValue(null), update: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }), create: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }) };
    const prisma = { usuario, $transaction: jest.fn() };
    return { usuario, prisma, service: new UsuariosService(prisma as any) };
  };
  const create = { nome: 'Teste', email: 'synthetic@example.test', senha: 'segredo forte' };

  it.each(['criar', 'update', 'updateRole'] as const)('ADMIN não atribui SUPER_ADMIN por %s', async (operation) => {
    const { service, usuario, prisma } = makeService();
    const run = operation === 'criar' ? service.criar(3, { ...create, role: 'SUPER_ADMIN' as any }, admin)
      : operation === 'update' ? service.update(7, 3, { role: 'SUPER_ADMIN' as any }, admin)
      : service.updateRole(7, 3, { role: 'SUPER_ADMIN' as any }, admin);
    await expect(run).rejects.toThrow();
    expect(usuario.create).not.toHaveBeenCalled();
    expect(usuario.update).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each(['aprovar', 'desativar', 'alterarSenha', 'resetarSenha', 'deletar', 'update', 'updateRole'] as const)(
    'ADMIN não modifica conta SUPER_ADMIN por %s', async (operation) => {
      const { service, usuario, prisma } = makeService('SUPER_ADMIN');
      const run = operation === 'alterarSenha' ? service.alterarSenha(7, 3, { novaSenha: 'segredo forte' }, admin)
        : operation === 'update' ? service.update(7, 3, { nome: 'Outro' }, admin)
        : operation === 'updateRole' ? service.updateRole(7, 3, { role: 'ADMIN' as any }, admin)
        : service[operation](7, 3, admin);
      await expect(run).rejects.toThrow();
      expect(usuario.update).not.toHaveBeenCalled();
      expect(usuario.deleteMany).not.toHaveBeenCalled();
      expect(usuario.updateMany).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

  it('personificação não concede mutações administrativas nem criação', async () => {
    const { service, usuario } = makeService();
    const impersonated = { ...admin, impersonating: true, operatorId: 2 };
    await expect(service.updateRole(7, 3, { role: 'SUPER_ADMIN' as any }, impersonated)).rejects.toThrow();
    await expect(service.criar(3, { ...create, role: 'ADMIN' as any }, impersonated)).rejects.toThrow();
    expect(usuario.update).not.toHaveBeenCalled();
    expect(usuario.create).not.toHaveBeenCalled();
  });

  it('ADMIN não atravessa tenant mesmo com ID de restaurante escolhido', async () => {
    const { service, usuario } = makeService();
    await expect(service.desativar(7, 4, admin)).rejects.toThrow();
    expect(usuario.update).not.toHaveBeenCalled();
  });

  it('SUPER_ADMIN legítimo atribui papel global em tenant selecionado', async () => {
    const { service, usuario } = makeService();
    await service.updateRole(7, 3, { role: 'SUPER_ADMIN' as any }, support);
    expect(usuario.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' }, data: { role: 'SUPER_ADMIN' } }));
  });

  it('ADMIN legítimo gerencia funcionário do próprio tenant', async () => {
    const { service, usuario } = makeService();
    await service.updateRole(7, 3, { role: 'ADMIN' as any }, admin);
    expect(usuario.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' }, data: { role: 'ADMIN' } }));
  });

  it('não devolve dados de conta promovida após mutação concorrente', async () => {
    const { service, usuario } = makeService();
    usuario.findFirst.mockResolvedValueOnce({ id: 7, restauranteId: 3, role: 'COLLABORATOR' })
      .mockResolvedValueOnce(null);
    await expect(service.update(7, 3, { nome: 'Outro' }, admin)).rejects.toThrow('Usuário alterado');
    expect(usuario.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' },
    }));
  });
});
