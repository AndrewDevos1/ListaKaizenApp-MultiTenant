import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import { isAbsolute, resolve } from 'path';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { TermoPdfService } from './termo-pdf.service';

type MetodoAceite = 'ASSINATURA_DESENHADA' | 'REAUTENTICACAO_SENHA';

@Injectable()
export class AceiteTermoEpiService {
  constructor(private readonly prisma: PrismaService, private readonly pdf: TermoPdfService) {}
  private hash(value: unknown) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }

  async criarTermo(restauranteId: number, criadoPorId: number, versao: string, texto: string) {
    const cleanVersion = versao?.trim();
    if (!cleanVersion || !texto?.trim()) throw new BadRequestException('Versão e texto são obrigatórios');
    const hashTermo = createHash('sha256').update(texto).digest('hex');
    return this.prisma.termoResponsabilidade.create({ data: { restauranteId, criadoPorId, versao: cleanVersion, texto, hashTermo } });
  }

  listarTermos(restauranteId: number) { return this.prisma.termoResponsabilidade.findMany({ where: { restauranteId }, orderBy: { criadoEm: 'desc' } }); }

  private async reautenticar(restauranteId: number, funcionarioId: number, senha: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${restauranteId}::int, ${funcionarioId}::int)`;
      const now = new Date();
      const limite = await (tx as any).aceiteTermoEpiReautenticacaoLimite.findUnique({ where: { restauranteId_funcionarioId: { restauranteId, funcionarioId } } });
      if (limite?.bloqueadoAte && limite.bloqueadoAte > now) {
        await tx.appLog.create({ data: { acao: 'ACEITE_TERMO_REAUTENTICACAO_BLOQUEADO', entidade: 'AceiteTermoEpi', restauranteId, usuarioId: funcionarioId } });
        return 'BLOQUEADO' as const;
      }
      const usuario = await tx.usuario.findFirst({ where: { id: funcionarioId, restauranteId } });
      if (!usuario || !(await bcrypt.compare(senha, usuario.senha))) {
        const janelaExpirada = !limite || limite.janelaIniciadaEm < new Date(now.getTime() - 15 * 60_000);
        const falhas = janelaExpirada ? 1 : limite.falhas + 1;
        const bloqueadoAte = falhas >= 5 ? new Date(now.getTime() + 15 * 60_000) : null;
        await (tx as any).aceiteTermoEpiReautenticacaoLimite.upsert({ where: { restauranteId_funcionarioId: { restauranteId, funcionarioId } }, create: { restauranteId, funcionarioId, falhas, janelaIniciadaEm: now, bloqueadoAte }, update: { falhas, janelaIniciadaEm: janelaExpirada ? now : limite.janelaIniciadaEm, bloqueadoAte, atualizadoEm: now } });
        await tx.appLog.create({ data: { acao: bloqueadoAte ? 'ACEITE_TERMO_REAUTENTICACAO_BLOQUEADO' : 'ACEITE_TERMO_REAUTENTICACAO_FALHOU', entidade: 'AceiteTermoEpi', restauranteId, usuarioId: funcionarioId } });
        return bloqueadoAte ? 'BLOQUEADO' as const : 'INVALIDO' as const;
      }
      await (tx as any).aceiteTermoEpiReautenticacaoLimite.upsert({ where: { restauranteId_funcionarioId: { restauranteId, funcionarioId } }, create: { restauranteId, funcionarioId, falhas: 0, janelaIniciadaEm: now }, update: { falhas: 0, bloqueadoAte: null, janelaIniciadaEm: now, atualizadoEm: now } });
      await tx.appLog.create({ data: { acao: 'ACEITE_TERMO_REAUTENTICACAO_SUCESSO', entidade: 'AceiteTermoEpi', restauranteId, usuarioId: funcionarioId } });
      return 'OK' as const;
    });
    if (result === 'BLOQUEADO') throw new HttpException('Muitas tentativas. Aguarde e tente novamente.', HttpStatus.TOO_MANY_REQUESTS);
    if (result === 'INVALIDO') throw new UnauthorizedException('Credenciais inválidas');
  }

  async aceitar(restauranteId: number, funcionarioId: number, entregaId: number, input: { termoId: number; assinatura?: string; senha?: string; metodo?: MetodoAceite; hashTermo: string; lido: boolean }) {
    const metodo = input.metodo ?? 'ASSINATURA_DESENHADA';
    if (!input?.termoId || (metodo === 'ASSINATURA_DESENHADA' && (!input.assinatura?.trim() || input.senha !== undefined)) || (metodo === 'REAUTENTICACAO_SENHA' && (!input.senha?.trim() || input.assinatura !== undefined))) throw new BadRequestException('Dados de aceite inválidos');
    if (input.lido !== true) throw new BadRequestException('Confirme a leitura do termo');
    if (!/^[a-f0-9]{64}$/i.test(input.hashTermo ?? '')) throw new BadRequestException('Hash do termo inválido');
    const entrega = await this.prisma.entregaEpi.findFirst({ where: { id: entregaId, restauranteId, funcionarioId }, include: { funcionario: true, itens: true } });
    if (!entrega) throw new ForbiddenException('Entrega não pertence ao colaborador ou tenant');
    if (metodo === 'REAUTENTICACAO_SENHA') await this.reautenticar(restauranteId, funcionarioId, input.senha!);
    const termo = await this.prisma.termoResponsabilidade.findFirst({ where: { id: input.termoId, restauranteId } });
    if (!termo) throw new NotFoundException('Termo não encontrado');
    if (termo.hashTermo !== input.hashTermo) throw new ConflictException('O termo foi alterado; releia a versão atual');
    const assinaturaHash = metodo === 'ASSINATURA_DESENHADA' ? createHash('sha256').update(input.assinatura!.trim()).digest('hex') : undefined;
    const payloadHash = this.hash({ metodo, termoId: termo.id, hashTermo: termo.hashTermo, lido: true, ...(assinaturaHash ? { assinaturaHash } : {}) });
    const legacyDrawingPayloadHash = metodo === 'ASSINATURA_DESENHADA'
      ? this.hash({ termoId: termo.id, hashTermo: termo.hashTermo, lido: true, assinatura: input.assinatura!.trim() })
      : undefined;
    const isReplay = (aceite?: { hashPayload: string } | null) => aceite?.hashPayload === payloadHash || (metodo === 'ASSINATURA_DESENHADA' && aceite?.hashPayload === legacyDrawingPayloadHash);
    const existing = await this.prisma.aceiteTermoEpi.findFirst({ where: { entregaId, restauranteId, funcionarioId } });
    if (existing) { if (isReplay(existing)) return existing; throw new ConflictException('Entrega já possui aceite com outro payload'); }
    if (entrega.status === 'CANCELADO' || entrega.statusAceite !== 'PENDENTE' || entrega.statusFisico !== 'ENTREGUE') throw new ConflictException('Entrega física confirmada e aceite pendente são obrigatórios');
    if (entrega.itens.some((item) => item.valorReferenciaSnapshot === null || new Prisma.Decimal(item.valorReferenciaSnapshot).lessThanOrEqualTo(0))) throw new ConflictException('Snapshot de valor pendente de saneamento; termo bloqueado');
    const aceitoEm = new Date(); const itens = entrega.itens.map((item) => ({ nome: item.materialNomeSnapshot, categoria: String(item.categoriaSnapshot), quantidade: item.quantidade.toString(), valorReferencia: item.valorReferenciaSnapshot!.toString(), condicao: item.condicaoSnapshot, variante: item.varianteSnapshot, retornavel: item.retornavelSnapshot }));
    const staged = await this.pdf.stage(await this.pdf.generate({ termoTexto: termo.texto, termoVersao: termo.versao, colaboradorNome: entrega.funcionario.nome, aceitoEm, itens, signature: input.assinatura, metodo, hashTermo: termo.hashTermo }));
    let promoted = false;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const result = await tx.entregaEpi.updateMany({ where: { id: entregaId, restauranteId, funcionarioId, status: 'PENDENTE', statusAceite: 'PENDENTE', statusFisico: 'ENTREGUE' }, data: { status: 'ACEITO', statusAceite: 'ACEITO', aceitoEm } });
        if (!result.count) { const replay = await tx.aceiteTermoEpi.findFirst({ where: { entregaId, restauranteId, funcionarioId } }); if (isReplay(replay)) return replay; throw new ConflictException('Entrega já decidida'); }
        const aceite = await tx.aceiteTermoEpi.create({ data: { restauranteId, entregaId, termoId: termo.id, funcionarioId, snapshot: JSON.parse(staged.snapshot), hashPayload: payloadHash, hashSnapshot: staged.snapshotHash, metodo, hashAssinatura: metodo === 'ASSINATURA_DESENHADA' ? staged.signatureHash : null, reauthenticatedAt: metodo === 'REAUTENTICACAO_SENHA' ? aceitoEm : null, hashDocumento: staged.documentHash, hashPdf: staged.pdfHash, storageKey: staged.storageKey, aceitoEm } });
        await tx.entregaEpiEvento.create({ data: { restauranteId, entregaId, tipo: metodo === 'REAUTENTICACAO_SENHA' ? 'ACEITE_TERMO_REAUTENTICADO' : 'ACEITE_ELETRONICO', atorId: funcionarioId, metadados: { termoId: termo.id, aceiteId: aceite.id, hashPdf: staged.pdfHash } } });
        await this.pdf.promote(staged); promoted = true; return aceite;
      });
    } catch (error) { if (promoted) await this.pdf.remove(staged); else await this.pdf.discard(staged); if ((error as any)?.code !== 'P2002') throw error; const replay = await this.prisma.aceiteTermoEpi.findFirst({ where: { entregaId, restauranteId, funcionarioId } }); if (isReplay(replay)) return replay; throw new ConflictException('Entrega já possui aceite com outro payload'); }
  }

  async obterPdf(restauranteId: number, id: number, funcionarioId?: number) {
    const aceite = await this.prisma.aceiteTermoEpi.findFirst({ where: { id, restauranteId, ...(funcionarioId ? { funcionarioId } : {}) } });
    if (!aceite) throw new NotFoundException('Comprovante não encontrado');
    const root = resolve(process.env.PRIVATE_DOCUMENT_STORAGE ?? `${process.cwd()}/private-storage`); const path = resolve(root, aceite.storageKey);
    if (isAbsolute(aceite.storageKey) || !path.startsWith(`${root}/`)) throw new NotFoundException('Comprovante inválido');
    const bytes = await readFile(path); if (createHash('sha256').update(bytes).digest('hex') !== aceite.hashPdf) throw new ConflictException('Integridade do comprovante inválida'); return { bytes, hash: aceite.hashPdf };
  }
}
