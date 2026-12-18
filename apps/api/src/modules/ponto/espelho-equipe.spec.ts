import { EspelhoEquipeController } from './espelho.controller';

describe('espelho delegado', () => {
  it('nega sujeito ausente e consulta apenas pessoa autorizada', async () => {
    const service: any = { consultarEquipe: jest.fn().mockResolvedValue({ registros: [] }) };
    const prisma: any = {};
    const auth: any = {};
    const controller = new EspelhoEquipeController(service, prisma, auth);
    const actor = { id: 2, role: 'COLLABORATOR', restauranteId: 7 };
    await expect(controller.consultar(actor, 7, 'invalid', '2026-12')).rejects.toThrow();
    expect(service.consultarEquipe).not.toHaveBeenCalled();
    await controller.consultar(actor, 7, '3', '2026-12');
    expect(service.consultarEquipe).toHaveBeenCalledWith(actor, 7, 3, '2026-12', auth);
  });
});
