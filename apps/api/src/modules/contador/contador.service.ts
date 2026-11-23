import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ContadorPermissao, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { DocumentosFuncionarioService } from '../prontuarios/documentos-funcionario.service';
import { EspelhoService } from '../ponto/espelho.service';

@Injectable()
export class ContadorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly espelho: EspelhoService,
    private readonly documentosFuncionario: DocumentosFuncionarioService,
  ) {}

  restaurantes(contadorId: number) {
    return this.prisma.contadorRestaurante.findMany({
      where: { contadorId, permissoes: { isEmpty: false } },
      select: { restaurante: { select: { id: true, nome: true } }, permissoes: true },
      orderBy: { restaurante: { nome: 'asc' } },
    });
  }

  async funcionarios(contadorId: number, restauranteId: number) {
    await this.requireAnyPermission(contadorId, restauranteId);
    const rows = await this.prisma.contadorFuncionario.findMany({
      where: { contadorId, restauranteId, funcionario: { restauranteId, role: 'COLLABORATOR', ativo: true } },
      select: { funcionario: { select: { id: true, nome: true } } },
      orderBy: { funcionario: { nome: 'asc' } },
    });
    return rows.map(({ funcionario }) => funcionario);
  }

  async ponto(contadorId: number, restauranteId: number, funcionarioId: number, inicio?: Date, fim?: Date) {
    await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.PONTO);
    return this.prisma.registroPonto.findMany({
      where: { usuarioId: funcionarioId, restauranteId, removidoEm: null, ...(inicio || fim ? { dataOperacional: { ...(inicio ? { gte: inicioDoDiaUtc(inicio) } : {}), ...(fim ? { lte: fimDoDiaUtc(fim) } : {}) } } : {}) },
      orderBy: [{ registradoEm: 'desc' }, { id: 'desc' }],
    });
  }

  async espelhoMensal(contadorId: number, restauranteId: number, funcionarioId: number, competencia: string) {
    await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.PONTO);
    return this.espelho.consultar(restauranteId, funcionarioId, competencia);
  }

  async documentos(contadorId: number, restauranteId: number, funcionarioId: number) {
    await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.DOCUMENTOS);
    return this.documentosFuncionario.listar(restauranteId, funcionarioId);
  }

  async obterDocumento(contadorId: number, restauranteId: number, funcionarioId: number, documentoId: number) {
    await this.requireFuncionario(contadorId, restauranteId, funcionarioId, ContadorPermissao.DOCUMENTOS);
    return this.documentosFuncionario.obter(restauranteId, funcionarioId, documentoId, contadorId);
  }

  async configurarVinculo(adminId: number, restauranteId: number, contadorId: number, funcionarioId: number, permissoes: ContadorPermissao[]) {
    const admin = await this.prisma.usuario.findFirst({ where: { id: adminId, role: { in: ['ADMIN', 'SUPER_ADMIN'] }, OR: [{ role: 'SUPER_ADMIN' }, { role: 'ADMIN', restauranteId }] }, select: { id: true } });
    if (!admin) throw new ForbiddenException('Administrador fora do restaurante');
    const contador = await this.prisma.usuario.findFirst({ where: { id: contadorId, role: 'CONTADOR', ativo: true }, select: { id: true } });
    if (!contador) throw new NotFoundException('Usuário não encontrado no escopo permitido');
    if (permissoes.length) {
      const funcionario = await this.prisma.usuario.findFirst({ where: { id: funcionarioId, restauranteId, role: 'COLLABORATOR', ativo: true }, select: { id: true } });
      if (!funcionario) throw new NotFoundException('Usuário não encontrado no escopo permitido');
    }
    const permissions = [...new Set(permissoes)];
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.contadorRestaurante.upsert({ where: { contadorId_restauranteId: { contadorId, restauranteId } }, create: { contadorId, restauranteId, permissoes: permissions }, update: { permissoes: permissions } });
      if (!permissions.length) {
        await tx.contadorFuncionario.deleteMany({ where: { contadorId, restauranteId } });
        return { contadorId, restauranteId, permissoes: permissions };
      }
      return tx.contadorFuncionario.upsert({ where: { contadorId_restauranteId_funcionarioId: { contadorId, restauranteId, funcionarioId } }, create: { contadorId, restauranteId, funcionarioId }, update: {} });
    });
  }

  private async requireFuncionario(contadorId: number, restauranteId: number, funcionarioId: number, permissao: ContadorPermissao) {
    const vinculo = await this.prisma.contadorFuncionario.findFirst({ where: { contadorId, restauranteId, funcionarioId, funcionario: { restauranteId, role: 'COLLABORATOR', ativo: true }, contador: { contadoresRestaurantes: { some: { restauranteId, permissoes: { has: permissao } } } } }, select: { id: true } });
    if (!vinculo) throw new ForbiddenException('Funcionário não autorizado para este contador');
  }

  private async requireAnyPermission(contadorId: number, restauranteId: number) {
    const acesso = await this.prisma.contadorRestaurante.findFirst({ where: { contadorId, restauranteId, permissoes: { isEmpty: false } }, select: { id: true } });
    if (!acesso) throw new ForbiddenException('Contador sem permissão neste restaurante');
  }
}

function inicioDoDiaUtc(data: Date) { return new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), data.getUTCDate())); }
function fimDoDiaUtc(data: Date) { return new Date(inicioDoDiaUtc(data).valueOf() + 86_400_000 - 1); }
