import { EspelhoEquipeController } from './espelho.controller';

describe('espelho delegado', () => {
  it('nega sujeito ausente e consulta apenas pessoa autorizada', async () => {
    const service: any = { consultarRh: jest.fn().mockResolvedValue({ registros: [] }) };
    const prisma: any = { usuario: { findFirst: jest.fn().mockResolvedValue(null) } };
    const auth: any = { allowed: jest.fn().mockResolvedValue(true) };
    const controller = new EspelhoEquipeController(service, prisma, auth);
    const actor = { id: 2, role: 'COLLABORATOR', restauranteId: 7 };
    await expect(controller.consultar(actor, 7, '3', '2026-12')).rejects.toThrow();
    expect(service.consultarRh).not.toHaveBeenCalled();
    prisma.usuario.findFirst.mockResolvedValue({ id: 3, restauranteId: 7, ativo: true, aprovado: true, areas: [{ areaId: 9 }] });
    await controller.consultar(actor, 7, '3', '2026-12');
    expect(auth.allowed).toHaveBeenCalledWith(actor, 7, 'PONTO_ESPELHO_EQUIPE_LER', expect.objectContaining({ id: 3 }));
    expect(service.consultarRh).toHaveBeenCalledWith(7, 3, '2026-12');
    auth.allowed.mockResolvedValue(false);
    await expect(controller.consultar(actor, 7, '3', '2026-12')).rejects.toThrow();
  });
});
