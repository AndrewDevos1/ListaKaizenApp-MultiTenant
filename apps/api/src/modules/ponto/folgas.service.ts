import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, Logger,
  NotFoundException, OnApplicationBootstrap, OnModuleDestroy,
} from '@nestjs/common';
import { PedidoFolga, Prisma, SituacaoFolga } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { adicionarDias, dataCivilValida, dataIso, dataUtc, EspelhoService, instanteLocal } from './espelho.service';
import { calcularDisponivel, conferirCarga, sobrepoeAtestado } from './folgas-regras';

class TurnoAnteriorEmCurso extends ConflictException {}

type Tx = Prisma.TransactionClient;
type Acao = 'APROVADA' | 'RETIRADA' | 'RECUSADA' | 'CANCELADA' | 'EFETIVADA' | 'ESTORNADA';
const ativas: SituacaoFolga[] = ['PENDENTE', 'APROVADA', 'REVISAO', 'EFETIVADA'];
const hoje = () => instanteLocal(new Date(Date.now())).data;
const leitura = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };
const rotulos = {
  PENDENTE: 'solicitada', RETIRADA: 'retirada', RECUSADA: 'recusada', APROVADA: 'aprovada',
  CANCELADA: 'cancelada', EFETIVADA: 'efetivada', REVISAO: 'aguardando conferência',
};

@Injectable()
export class FolgasService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(FolgasService.name);
  private timer?: NodeJS.Timeout;
  constructor(private readonly prisma: PrismaService, private readonly espelho: EspelhoService) {}

  async configurar(restauranteId: number, usuarioId: number, habilitada: boolean) {
    return this.prisma.$transaction(async tx => {
      await tx.restaurante.update({
        where: { id: restauranteId }, data: { folgaCompensatoriaAtiva: habilitada }, select: { id: true },
      });
      await tx.appLog.create({ data: {
        restauranteId, usuarioId, acao: 'CONFIGURAR_FOLGA_COMPENSATORIA',
        entidade: 'Restaurante', entidadeId: restauranteId, detalhes: { habilitada },
      } });
      return { habilitada };
    });
  }

  private async habilitada(db: Tx, id: number) {
    const config = await db.restaurante.findUnique({
      where: { id }, select: { moduloPonto: true, folgaCompensatoriaAtiva: true },
    });
    return !!(config?.moduloPonto && config.folgaCompensatoriaAtiva);
  }

  private async resumo(db: Tx, restauranteId: number, usuarioId: number,
    acumulado: Parameters<typeof calcularDisponivel>[0], ignorar?: number) {
    const reservas = await db.pedidoFolga.aggregate({
      where: { restauranteId, usuarioId, situacao: 'APROVADA', ...(ignorar && { id: { not: ignorar } }) },
      _sum: { cargaMinutos: true },
    });
    return calcularDisponivel(acumulado, reservas._sum.cargaMinutos ?? 0);
  }

  // A troca de reserva por débito não pode aparecer pela metade na mesma leitura.
  listar(restauranteId: number, usuarioId?: number) {
    return this.prisma.$transaction(async db => {
      const habilitada = await this.habilitada(db, restauranteId);
      const pedidos = await db.pedidoFolga.findMany({
        where: { restauranteId, usuarioId },
        select: {
          id: true, data: true, situacao: true, motivo: true, entrada: true, saida: true, intervaloMinutos: true,
          cargaMinutos: true, debitoId: true, estornoId: true, atualizadoEm: true, usuario: { select: { nome: true } },
        },
        orderBy: [{ atualizadoEm: 'desc' }, { id: 'desc' }],
      });
      const base = { habilitada, pedidos, hoje: hoje() };
      if (!usuarioId || (!habilitada && !pedidos.length)) return base;
      const { acumulado } = await this.espelho.consultar(restauranteId, usuarioId, base.hoje.slice(0, 7), { db, comAcumulado: true });
      return { ...base, saldo: await this.resumo(db, restauranteId, usuarioId, acumulado) };
    }, leitura);
  }

  previa(restauranteId: number, usuarioId: number, data: string) {
    return this.prisma.$transaction(db => this.conferir(db, restauranteId, usuarioId, data), leitura);
  }

  previaGestor(restauranteId: number, id: number) {
    return this.prisma.$transaction(async db => {
      const p = await this.obter(db, restauranteId, id);
      if (p.situacao !== 'PENDENTE' && p.situacao !== 'REVISAO') throw new ConflictException('Pedido já decidido.');
      return this.conferir(db, restauranteId, p.usuarioId, dataIso(p.data), p, p.situacao === 'REVISAO');
    }, leitura);
  }

  private async conferir(db: Tx, restauranteId: number, usuarioId: number, data: string,
    pedido?: PedidoFolga, efetivar = false) {
    if (typeof data !== 'string' || !dataCivilValida(data)) throw new BadRequestException('Data inválida.');
    if (!efetivar && !await this.habilitada(db, restauranteId)) throw new ForbiddenException('Troca por folga desativada.');
    if (efetivar ? data > hoje() : data <= hoje()) {
      throw new ConflictException(efetivar ? 'Aguarde o dia da folga.' : 'Escolha uma data futura.');
    }
    const chave = { restauranteId, usuarioId };
    if (!await db.usuario.findFirst({ where: { id: usuarioId, restauranteId, role: 'COLLABORATOR', ativo: true, aprovado: true }, select: { id: true } })) {
      throw new ConflictException('Colaborador sem vínculo ativo no restaurante.');
    }
    const mes = data.slice(0, 7), atual = hoje().slice(0, 7);
    const { dias, acumulado } = await this.espelho.consultar(restauranteId, usuarioId, mes, { db, comAcumulado: true });
    const dia = dias.find(d => d.data === data);
    if (!acumulado) throw new ConflictException('Defina a admissão no espelho de ponto.');
    if (!dia || dia.foraDoVinculo) throw new ConflictException('Data fora do vínculo.');
    if (dia.classificacao || dia.batidas.length || dia.conflitos.ativo ||
        dia.lancamentos.some(l => l.tipo === 'FOLGA_COMPENSATORIA')) {
      throw new ConflictException('Há ausência, batida, compensação ou conflito na jornada.');
    }
    const j = dia.jornadaEfetiva;
    if (!j?.trabalha || !j.entradaPrevista || !j.saidaPrevista || !dia.minutosPrevistos || dia.minutosPrevistos < 0 ||
        (j.modalidadeIntervalo && j.modalidadeIntervalo !== 'SEM_INTERVALO' && !dia.intervaloPrevistoMinutos)) {
      throw new ConflictException('Sem turno de trabalho válido nesta data.');
    }
    const entrada = j.entradaPrevista, saida = j.saidaPrevista;
    const assinatura = createHash('sha256').update(JSON.stringify([restauranteId, usuarioId, data, j, dia.fonteJornada, dia.excecao])).digest('hex');
    if (pedido && pedido.assinatura !== assinatura) {
      throw new ConflictException('A jornada mudou. O colaborador precisa confirmar um novo pedido.');
    }
    const fim = dia.overnight ? adicionarDias(data, 1) : data;
    // Após a meia-noite a batida continua vinculada à data da entrada.
    // Compare o instante local mesmo que a data operacional seja outra.
    const proximas = await db.registroPonto.findMany({
      where: { ...chave, removidoEm: null, registradoEm: { gte: dataUtc(data), lt: dataUtc(adicionarDias(fim, 2)) } },
      select: { registradoEm: true },
    });
    if (proximas.some(b => {
      const local = instanteLocal(b.registradoEm);
      const instante = local.data + local.hora;
      return instante >= data + entrada && instante < fim + saida;
    })) throw new ConflictException('Há batida dentro do turno solicitado.');
    const vizinhos = await db.pedidoFolga.findMany({
      where: { ...chave, situacao: { in: ativas }, ...(pedido && { id: { not: pedido.id } }),
        data: { gte: dataUtc(adicionarDias(data, -1)), lte: dataUtc(fim) } },
      select: { data: true, entrada: true, saida: true },
    });
    if (vizinhos.some(p => {
      const inicio = dataIso(p.data);
      const ultimo = p.saida < p.entrada ? adicionarDias(inicio, 1) : inicio;
      return inicio === data || (inicio + p.entrada < fim + saida && ultimo + p.saida > data + entrada);
    })) throw new ConflictException('Já existe um pedido para esse turno.');
    const atestados = await db.atestado.findMany({
      where: { ...chave, situacao: { in: ['PENDENTE', 'APROVADO'] }, inicio: { lte: dataUtc(fim) }, fim: { gte: dataUtc(data) } },
      select: { inicio: true, fim: true, horaInicio: true, horaFim: true },
    });
    if (atestados.some(a => sobrepoeAtestado(a, data, entrada, saida))) throw new ConflictException('Há um atestado para esse turno.');
    // Uma nova tentativa pode ocorrer depois da saída ou em outra competência.
    // Simula só a retirada da carga do turno. Preserva ajustes do dia e débitos posteriores.
    const posicao = mes < atual
      ? (await this.espelho.consultar(restauranteId, usuarioId, atual, { db, comAcumulado: true })).acumulado
      : acumulado;
    if (efetivar && posicao?.diasPendentes && data === hoje()) {
      const ontem = adicionarDias(data, -1);
      const anteriores = ontem.startsWith(mes) ? dias
        : (await this.espelho.consultar(restauranteId, usuarioId, ontem.slice(0, 7), { db })).dias;
      const anterior = anteriores.find(d => d.data === ontem);
      const limite = anterior?.jornadaEfetiva?.saidaPrevista;
      if (anterior?.pendente && anterior.overnight && limite && instanteLocal(new Date(Date.now())).hora < limite) {
        throw new TurnoAnteriorEmCurso('Aguarde o encerramento do turno da véspera.');
      }
    }
    const projetado = efetivar && posicao?.saldoMinutos != null
      ? { ...posicao, saldoMinutos: posicao.saldoMinutos - (dia.saldoOperacionalMinutos ?? 0) + dia.minutosBancoHoras }
      : posicao;
    const saldo = await this.resumo(db, restauranteId, usuarioId, projetado, pedido?.id);
    const cargaMinutos = dia.minutosPrevistos;
    const depois = conferirCarga(saldo, cargaMinutos);
    return { data, entrada, saida, intervaloMinutos: dia.intervaloPrevistoMinutos ?? 0, cargaMinutos, assinatura, saldo, depois };
  }

  private async bloquear(tx: Tx, restauranteId: number, usuarioId: number) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${usuarioId}::int, ${restauranteId}::int)`;
  }

  solicitar(restauranteId: number, usuarioId: number, data: string, assinatura: string) {
    return this.prisma.$transaction(async tx => {
      await this.bloquear(tx, restauranteId, usuarioId);
      const turno = await this.conferir(tx, restauranteId, usuarioId, data);
      if (turno.assinatura !== assinatura) throw new ConflictException('A jornada mudou. Confira a prévia novamente.');
      const { entrada, saida, intervaloMinutos, cargaMinutos } = turno;
      const p = await tx.pedidoFolga.create({ data: {
        restauranteId, usuarioId, data: dataUtc(data), entrada, saida, intervaloMinutos, cargaMinutos, assinatura,
      } });
      return this.registrar(tx, p, usuarioId);
    });
  }

  private async obter(db: Tx, restauranteId: number, id: number, usuarioId?: number) {
    const pedido = await db.pedidoFolga.findFirst({ where: { id, restauranteId, usuarioId } });
    if (!pedido) throw new NotFoundException('Pedido de folga não encontrado.');
    return pedido;
  }

  decidir(restauranteId: number, ator: number, id: number, acao: Acao, motivo?: string) {
    return this.prisma.$transaction(async tx => {
      const dono = acao === 'RETIRADA' ? ator : undefined;
      const alvo = await this.obter(tx, restauranteId, id, dono);
      if (!dono && alvo.usuarioId === ator) throw new ForbiddenException('Não é possível decidir o próprio pedido.');
      await this.bloquear(tx, restauranteId, alvo.usuarioId);
      const p = await this.obter(tx, restauranteId, id, dono);
      const permitida = acao === 'CANCELADA' ? ['APROVADA', 'REVISAO'].includes(p.situacao)
        : acao === 'ESTORNADA' ? p.situacao === 'EFETIVADA'
        : acao === 'EFETIVADA' ? p.situacao === 'REVISAO' : p.situacao === 'PENDENTE';
      if (!permitida) throw new ConflictException('Situação alterada. Atualize os pedidos.');
      if (acao === 'EFETIVADA') return this.efetivar(tx, p, ator);
      if (acao === 'APROVADA') await this.conferir(tx, restauranteId, p.usuarioId, dataIso(p.data), p);
      const estornoId = acao === 'ESTORNADA' ? await this.estornar(tx, p, ator, motivo!.trim()) : undefined;
      const atualizado = await tx.pedidoFolga.update({ where: { id }, data: {
        situacao: acao === 'ESTORNADA' ? 'CANCELADA' : acao, motivo: motivo?.trim() ?? null, estornoId,
        ...(p.situacao === 'PENDENTE' && !dono && { gestorId: ator }),
      } });
      return this.registrar(tx, atualizado, ator);
    });
  }

  private async lancar(tx: Tx, p: PedidoFolga, criadoPorId: number, estorno?: string) {
    const { usuarioId, restauranteId, data: dataReferencia, cargaMinutos, id } = p;
    const { id: movimento } = await tx.lancamentoBancoHoras.create({ data: {
      usuarioId, restauranteId, dataReferencia, criadoPorId, tipo: 'FOLGA_COMPENSATORIA',
      minutosDelta: estorno ? cargaMinutos : -cargaMinutos,
      motivo: estorno ? `Estorno da folga #${id} · ${estorno}` : `Folga compensatória #${id}`,
    } });
    return movimento;
  }

  private async estornar(tx: Tx, p: PedidoFolga, ator: number, motivo: string) {
    const { count } = await tx.classificacaoAusencia.updateMany({
      where: { pedidoFolgaId: p.id, restauranteId: p.restauranteId, usuarioId: p.usuarioId, tipo: 'FOLGA', data: p.data },
      data: { pedidoFolgaId: null, classificadoPorId: ator, motivo: 'Folga comum após estorno · ' + motivo },
    });
    if (count !== 1 || !p.debitoId || p.estornoId) throw new ConflictException('Confira a folga e o débito vinculados.');
    return this.lancar(tx, p, ator, motivo);
  }

  private async efetivar(tx: Tx, p: PedidoFolga, revisor?: number) {
    const { usuarioId, restauranteId, id, data } = p;
    try {
      await this.conferir(tx, restauranteId, usuarioId, dataIso(data), p, true);
    } catch (erro) {
      if (revisor || !(erro instanceof ConflictException)) throw erro;
      // Uma jornada noturna em andamento não é uma divergência. Tentar no próximo ciclo.
      if (erro instanceof TurnoAnteriorEmCurso) return { id, situacao: p.situacao };
      const revisao = await tx.pedidoFolga.update({ where: { id }, data: { situacao: 'REVISAO', motivo: erro.message } });
      return this.registrar(tx, revisao, null);
    }
    const gestor = revisor ?? p.gestorId!;
    await tx.classificacaoAusencia.create({ data: {
      usuarioId, restauranteId, data, tipo: 'FOLGA', motivo: `Folga compensatória #${id}`,
      pedidoFolgaId: id, classificadoPorId: gestor,
    } });
    const debitoId = await this.lancar(tx, p, gestor);
    const atualizado = await tx.pedidoFolga.update({ where: { id }, data: { situacao: 'EFETIVADA', debitoId, motivo: null } });
    return this.registrar(tx, atualizado, revisor ?? null);
  }

  private async registrar(tx: Tx, p: PedidoFolga, ator: number | null) {
    const { restauranteId, usuarioId, id, situacao, motivo, cargaMinutos, debitoId, estornoId, gestorId } = p;
    const data = dataIso(p.data);
    await tx.appLog.create({ data: {
      restauranteId, usuarioId: ator, entidade: 'PedidoFolga', entidadeId: id, acao: 'FOLGA_' + (estornoId ? 'ESTORNADA' : situacao),
      detalhes: { data, usuarioId, gestorId, cargaMinutos, motivo, debitoId, estornoId },
    } });
    if (!['PENDENTE', 'RETIRADA'].includes(situacao)) {
      const texto = estornoId ? 'estornada e convertida em folga comum' : rotulos[situacao];
      await tx.notificacao.create({ data: {
        usuarioId, restauranteId, tipo: 'FOLGA_COMPENSATORIA', deepLink: '/collaborator/banco-horas',
        mensagem: `Folga de ${data.split('-').reverse().join('/')} ${texto}.${motivo ? ' ' + motivo : ''}`,
      } });
    }
    return { id, situacao, debitoId, estornoId };
  }

  // Executa na virada da data operacional e recupera aprovações após reinício.
  // Réplicas e novas tentativas sempre releem o pedido sob a trava do colaborador.
  async processarVencidas() {
    const fila = await this.prisma.pedidoFolga.findMany({
      where: { situacao: 'APROVADA', data: { lte: dataUtc(hoje()) }, restaurante: { moduloPonto: true } },
      orderBy: [{ data: 'asc' }, { id: 'asc' }], select: { restauranteId: true, usuarioId: true, id: true },
    });
    for (const { restauranteId, usuarioId, id } of fila) {
      try {
        await this.prisma.$transaction(async tx => {
          await this.bloquear(tx, restauranteId, usuarioId);
          const p = await this.obter(tx, restauranteId, id);
          if (p.situacao !== 'APROVADA' || dataIso(p.data) > hoje()) return;
          const ativo = await tx.restaurante.findFirst({ where: { id: restauranteId, moduloPonto: true, ativo: true }, select: { id: true } });
          if (ativo) await this.efetivar(tx, p);
        });
      } catch {
        this.logger.error(`Falha ao efetivar folga #${id}. Nova tentativa no próximo ciclo.`);
      }
    }
  }

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    let ocupado = false;
    const executar = async () => {
      if (ocupado) return;
      ocupado = true;
      try { await this.processarVencidas(); }
      catch { this.logger.error('Não foi possível consultar folgas aprovadas.'); }
      finally { ocupado = false; }
    };
    this.timer = setInterval(executar, 60_000);
    this.timer.unref();
    void executar();
  }

  onModuleDestroy() { clearInterval(this.timer); }
}
