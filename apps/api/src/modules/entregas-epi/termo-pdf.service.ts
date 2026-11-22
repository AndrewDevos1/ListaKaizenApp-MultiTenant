import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { mkdir, rename, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import PDFDocument = require('pdfkit');
import { isIntactPng } from './png-integrity';

export type TermoItem = { nome: string; categoria: string; quantidade: string; valorReferencia: string; condicao?: string; variante?: string | null; retornavel: boolean };
export type TermoInput = { termoTexto: string; termoVersao: string; colaboradorNome: string; aceitoEm: Date; itens: TermoItem[]; signature?: string; metodo?: 'ASSINATURA_DESENHADA' | 'REAUTENTICACAO_SENHA'; hashTermo?: string };
export type GeneratedTermo = { pdf: Buffer; storageKey: string; snapshot: string; snapshotHash: string; signatureHash: string; documentHash: string; pdfHash: string };
export type StagedTermo = GeneratedTermo & { stagingKey: string };

export class TermoPdfService {
  constructor(private readonly storageRoot = process.env.PRIVATE_DOCUMENT_STORAGE ?? join(process.cwd(), 'private-storage')) {}

  private sha(value: Buffer | string) { return createHash('sha256').update(value).digest('hex'); }

  private signatureBytes(value: string) {
    const match = /^data:image\/png;base64,((?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/.exec(value.trim());
    if (!match) throw new BadRequestException('Assinatura PNG inválida');
    const padding = match[1].endsWith('==') ? 2 : match[1].endsWith('=') ? 1 : 0;
    if (match[1].length > Math.ceil((64 * 1024) / 3) * 4 || (match[1].length / 4) * 3 - padding > 64 * 1024) throw new BadRequestException('Assinatura PNG inválida');
    const bytes = Buffer.from(match[1], 'base64');
    if (!isIntactPng(bytes)) throw new BadRequestException('Assinatura PNG inválida');
    return bytes;
  }

  private pdf(input: TermoInput, signature?: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 48, compress: false, info: { Title: `Termo EPI ${input.termoVersao}`, Author: 'Lista Kaizen' } });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.fontSize(16).text('TERMO DE RESPONSABILIDADE', { align: 'center' }).moveDown();
      doc.fontSize(10).text(`Colaborador: ${input.colaboradorNome}`);
      doc.text(`Versão do termo: ${input.termoVersao}`);
      doc.text(`Aceite registrado em: ${input.aceitoEm.toISOString()}`).moveDown();
      doc.fontSize(11).text(input.termoTexto, { align: 'justify' }).moveDown();
      doc.fontSize(12).text('Materiais registrados', { underline: true }).moveDown(0.4);
      for (const item of input.itens) doc.fontSize(10).text(`${item.nome} | ${item.categoria} | qtd. ${item.quantidade} | referência R$ ${item.valorReferencia} | condição: ${item.condicao ?? '-'} | variante: ${item.variante ?? '-'} | ${item.retornavel ? 'retornável' : 'não retornável'}`);
      const footer = 'Documento gerado a partir do termo e do snapshot imutáveis. Minuta sujeita a revisão jurídica e administrativa.';
      const signatureHeight = 100;
      const blockHeight = signature ? 16 + signatureHeight + 40 : 52;
      if (doc.y + blockHeight > doc.page.height - doc.page.margins.bottom) doc.addPage();
      if (signature) {
        doc.moveDown().text('Assinatura eletrônica desenhada:');
        const signatureY = doc.y; doc.image(signature, 48, signatureY, { fit: [220, signatureHeight] }); doc.y = signatureY + signatureHeight;
      } else {
        doc.moveDown().fontSize(10).text('Aceite eletrônico confirmado por reautenticação com senha do próprio colaborador');
        doc.fontSize(8).text(`Método: REAUTENTICACAO_SENHA | hash do termo: ${input.hashTermo ?? ''}`);
      }
      doc.moveDown(0.8).fontSize(8).text(footer);
      doc.end();
    });
  }

  async generate(input: TermoInput): Promise<GeneratedTermo> {
    const signature = input.metodo === 'REAUTENTICACAO_SENHA' ? undefined : this.signatureBytes(input.signature ?? '');
    const snapshot = JSON.stringify({ termoTexto: input.termoTexto, termoVersao: input.termoVersao, colaboradorNome: input.colaboradorNome, aceitoEm: input.aceitoEm.toISOString(), itens: input.itens, metodo: input.metodo ?? 'ASSINATURA_DESENHADA', hashTermo: input.hashTermo });
    let pdf: Buffer;
    try { pdf = await this.pdf(input, signature); } catch { throw new BadRequestException('Assinatura PNG inválida'); }
    const signatureHash = signature ? this.sha(signature) : '';
    const documentHash = this.sha(snapshot + signatureHash);
    return { pdf, storageKey: `termos/termo-${documentHash}.pdf`, snapshot, snapshotHash: this.sha(snapshot), signatureHash, documentHash, pdfHash: this.sha(pdf) };
  }

  async stage(generated: GeneratedTermo): Promise<StagedTermo> {
    const stagingKey = `.staging/${generated.documentHash}-${Date.now()}-${process.pid}.pdf`;
    const path = join(this.storageRoot, stagingKey);
    await mkdir(join(this.storageRoot, '.staging'), { recursive: true });
    await writeFile(path, generated.pdf, { flag: 'wx' });
    return { ...generated, stagingKey };
  }

  async promote(staged: StagedTermo) {
    const destination = join(this.storageRoot, staged.storageKey);
    await mkdir(join(this.storageRoot, 'termos'), { recursive: true });
    try { await rename(join(this.storageRoot, staged.stagingKey), destination); }
    catch (error: any) { if (error?.code !== 'EEXIST') throw error; await this.discard(staged); }
  }

  async discard(staged: Pick<StagedTermo, 'stagingKey'>) { await rm(join(this.storageRoot, staged.stagingKey), { force: true }); }
  async remove(stored: Pick<GeneratedTermo, 'storageKey'>) { await rm(join(this.storageRoot, stored.storageKey), { force: true }); }
}
