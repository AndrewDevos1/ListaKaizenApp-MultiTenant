import * as bcrypt from 'bcrypt';
import { UsuariosService } from './usuarios.service';

describe('UsuariosService.resetarSenha', () => {
  it('hashes one cryptographically generated temporary password', async () => {
    const prisma = {
      usuario: {
        findFirst: jest.fn().mockResolvedValue({ id: 7 }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const service = new UsuariosService(prisma as any);

    const { novaSenha } = await service.resetarSenha(7, 3);

    expect(novaSenha).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(prisma.usuario.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 7 },
      data: { senha: expect.any(String) },
    }));
    expect(await bcrypt.compare(novaSenha, prisma.usuario.update.mock.calls[0][0].data.senha)).toBe(true);
  });
});
