import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class ProntuariosService {
  constructor(private readonly prisma: PrismaService) {}

  async consultar(restauranteId: number, funcionarioId: number) {
    const funcionario = await this.prisma.usuario.findFirst({
      where: { id: funcionarioId, restauranteId },
      select: { id: true, nome: true, email: true, username: true, role: true, aprovado: true, ativo: true, criadoEm: true },
    });
    if (!funcionario) throw new NotFoundException('Funcionário não encontrado para este restaurante');

    const [atestados, ausencias] = await Promise.all([
      this.prisma.atestado.findMany({
        where: { usuarioId: funcionarioId, restauranteId },
        select: { id: true, inicio: true, fim: true, horaInicio: true, horaFim: true, motivo: true, situacao: true, criadoEm: true, decididoEm: true, observacaoDecisao: true, criadoPor: { select: { id: true, nome: true } }, decididoPor: { select: { id: true, nome: true } } },
        orderBy: [{ inicio: 'desc' }, { criadoEm: 'desc' }],
      }),
      this.prisma.classificacaoAusencia.findMany({
        where: { usuarioId: funcionarioId, restauranteId },
        select: { id: true, data: true, tipo: true, motivo: true, criadoEm: true, atualizadoEm: true, classificadoPor: { select: { id: true, nome: true } } },
        orderBy: [{ data: 'desc' }, { atualizadoEm: 'desc' }],
      }),
    ]);

    return { funcionario, atestados, ausencias };
  }
}
