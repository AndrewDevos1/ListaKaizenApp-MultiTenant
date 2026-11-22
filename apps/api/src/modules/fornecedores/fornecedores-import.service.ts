import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { LinhaFornecedor, normalizarNomeFornecedor, parseFornecedoresCsv } from './fornecedores-csv';

type Acao = 'NOVO' | 'IGNORAR' | 'INVALIDO';
export type LinhaPreviewFornecedor = LinhaFornecedor & { acao: Acao; motivo?: string };

const PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;
const dup = (e: any) => e?.code === 'P2002';

// JSONB não preserva a ordem das chaves: o hash precisa ser calculado sobre forma canônica.
const canonico = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canonico)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v as object).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => [k, canonico(x)]))
      : v;

export const hashLinhas = (linhas: unknown) => createHash('sha256').update(JSON.stringify(canonico(linhas))).digest('hex');

@Injectable()
export class FornecedoresImportService {
  constructor(private readonly prisma: PrismaService) {}

  private async nomesExistentes(restauranteId: number, db: any = this.prisma): Promise<Set<string>> {
    const r: { nomeNormalizado: string }[] = await db.fornecedor.findMany({ where: { restauranteId }, select: { nomeNormalizado: true } });
    return new Set(r.map((f) => f.nomeNormalizado));
  }

  private classificar(linhas: LinhaFornecedor[], existentes: Set<string>): LinhaPreviewFornecedor[] {
    const vistos = new Set<string>();
    return linhas.map((l): LinhaPreviewFornecedor => {
      if (!l.valida) return { ...l, acao: 'INVALIDO' };
      const chave = normalizarNomeFornecedor(l.nome!);
      if (existentes.has(chave)) return { ...l, acao: 'IGNORAR', motivo: 'Já cadastrado' };
      if (vistos.has(chave)) return { ...l, acao: 'IGNORAR', motivo: 'Repetida no arquivo' };
      vistos.add(chave);
      return { ...l, acao: 'NOVO' };
    });
  }

  private resumo(linhas: LinhaPreviewFornecedor[]) {
    const c = (a: Acao) => linhas.filter((l) => l.acao === a).length;
    return { total: linhas.length, novos: c('NOVO'), ignorados: c('IGNORAR'), invalidos: c('INVALIDO') };
  }

  /** Valida o arquivo inteiro e persiste a pré-visualização; não escreve em fornecedores. */
  async preview(dto: { conteudo: string }, restauranteId: number, usuarioId: number) {
    const { linhas: brutas } = parseFornecedoresCsv(dto.conteudo);
    const linhas = this.classificar(brutas, await this.nomesExistentes(restauranteId));
    const token = randomUUID();
    await this.prisma.fornecedorImportacao.create({
      data: {
        token,
        restauranteId,
        criadoPorId: usuarioId,
        hash: hashLinhas(linhas),
        linhas: linhas as unknown as Prisma.InputJsonValue,
        expiraEm: new Date(Date.now() + PREVIEW_TTL_MS),
      },
    });
    return { token, resumo: this.resumo(linhas), linhas };
  }

  /** Idempotente por token; só cria fornecedores novos (nunca atualiza/sobrescreve existentes). */
  async confirmar(token: string, restauranteId: number, usuarioId: number) {
    const escopo = { token, restauranteId, criadoPorId: usuarioId };
    try {
      return await this.prisma.$transaction(async (tx) => {
        const p = await tx.fornecedorImportacao.findFirst({ where: escopo });
        if (!p) throw new NotFoundException('Pré-visualização não encontrada');
        if (p.status === 'CONFIRMADA') return { ...(p.resultado as object), repetida: true };
        if (hashLinhas(p.linhas) !== p.hash) throw new ConflictException('Pré-visualização inconsistente; gere uma nova');
        if (p.expiraEm.getTime() < Date.now()) throw new BadRequestException('Pré-visualização expirada; gere uma nova');
        const claim = await tx.fornecedorImportacao.updateMany({
          where: { ...escopo, status: 'PENDENTE' },
          data: { status: 'CONFIRMADA', confirmadoEm: new Date() },
        });
        if (claim.count !== 1) {
          const atual = await tx.fornecedorImportacao.findFirst({ where: escopo });
          if (atual?.status === 'CONFIRMADA' && atual.resultado) return { ...(atual.resultado as object), repetida: true };
          throw new ConflictException('Importação já em andamento');
        }
        const salvas = p.linhas as unknown as LinhaPreviewFornecedor[];
        const invalidos = salvas.filter((l) => l.acao === 'INVALIDO').length;
        let ignorados = salvas.filter((l) => l.acao === 'IGNORAR').length;
        // Revalida só as NOVO contra o estado atual do tenant (outra importação/cadastro pode ter ocorrido).
        const existentes = await this.nomesExistentes(restauranteId, tx);
        const criar: Prisma.FornecedorCreateManyInput[] = [];
        for (const l of salvas.filter((x) => x.acao === 'NOVO')) {
          const chave = normalizarNomeFornecedor(l.nome!);
          if (existentes.has(chave)) { ignorados++; continue; }
          existentes.add(chave);
          criar.push({
            nome: l.nome!, nomeNormalizado: chave, contato: l.contato ?? null, meioEnvio: l.meioEnvio ?? null,
            responsavel: l.responsavel ?? null, observacao: l.observacao ?? null, restauranteId,
          });
        }
        let aceitos = 0;
        if (criar.length) {
          // ON CONFLICT DO NOTHING: concorrência na chave (restaurante, nome normalizado) vira "ignorado".
          aceitos = (await tx.fornecedor.createMany({ data: criar, skipDuplicates: true })).count;
          ignorados += criar.length - aceitos;
        }
        const resultado = { aceitos, invalidos, ignorados };
        await tx.fornecedorImportacao.update({ where: { token }, data: { resultado } });
        return { ...resultado, repetida: false };
      });
    } catch (e) {
      if (dup(e)) throw new ConflictException('Conflito com fornecedor existente; nada foi gravado. Gere nova pré-visualização');
      throw e;
    }
  }
}
