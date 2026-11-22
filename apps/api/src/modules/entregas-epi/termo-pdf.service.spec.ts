import { createHash } from 'crypto';
import { TermoPdfService } from './termo-pdf.service';
import { badCrcPngDataUrl, badDeflatePngDataUrl, validPngDataUrl } from './png-fixtures';

describe('TermoPdfService', () => {
  it('gera PDF verdadeiro com texto, assinatura PNG e hashes determinísticos', async () => {
    const service = new TermoPdfService('/tmp/kaizen-termo-test');
    const signature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const result = await service.generate({
      termoTexto: 'Declaro responsabilidade pelos materiais recebidos.',
      termoVersao: '2026.1',
      colaboradorNome: 'Ana',
      aceitoEm: new Date('2026-11-19T12:00:00.000Z'),
      itens: [{ nome: 'Capacete', categoria: 'EPI', quantidade: '1', valorReferencia: '37.00', variante: 'M', retornavel: false }],
      signature,
    });
    expect(result.pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(result.pdfHash).toBe(createHash('sha256').update(result.pdf).digest('hex'));
    expect(result.signatureHash).toHaveLength(64);
    expect(result.pdf.toString('latin1')).toContain(Buffer.from('Declaro responsabilidade').toString('hex'));
  });

  it('termo longo mantém assinatura e rodapé na mesma página', async () => {
    const service = new TermoPdfService('/tmp/kaizen-termo-test');
    const item = { nome: 'Capacete', categoria: 'EPI', quantidade: '1', valorReferencia: '37.00', variante: 'M', retornavel: false };
    for (let n = 0; n <= 60; n++) {
      const { pdf } = await service.generate({ termoTexto: 'Declaro responsabilidade.', termoVersao: '1', colaboradorNome: 'Ana', aceitoEm: new Date('2026-11-19T12:00:00.000Z'), itens: Array(n).fill(item), signature: validPngDataUrl });
      const txt = pdf.toString('latin1');
      expect(txt.slice(0, 5)).toBe('%PDF-');
      const streams = new Map([...txt.matchAll(/(\d+) 0 obj\n<<[^>]*>>\nstream\n([\s\S]*?)\nendstream/g)].map((m) => [m[1], m[2]]));
      const paginas = [...txt.matchAll(/\/Type \/Page\n[^>]*?\/Contents (\d+) 0 R|\/Contents (\d+) 0 R[^>]*?\/Type \/Page\b/g)].map((m) => streams.get(m[1] ?? m[2]) ?? '');
      const comImagem = paginas.filter((c) => /\/I\d+ Do/.test(c));
      expect(comImagem).toHaveLength(1);
      expect(comImagem[0]).toContain('<446f');
    }
  });

  it('rejeita assinatura vazia ou formato não PNG', async () => {
    const service = new TermoPdfService('/tmp/kaizen-termo-test');
    await expect(service.generate({ termoTexto: 'x', termoVersao: '1', colaboradorNome: 'A', aceitoEm: new Date(), itens: [], signature: '' })).rejects.toThrow('Assinatura PNG inválida');
  });

  const base = { termoTexto: 'x', termoVersao: '1', colaboradorNome: 'A', aceitoEm: new Date(), itens: [] };
  it('gera PDF com PNG válido construído em teste', async () => {
    const r = await new TermoPdfService('/tmp/kaizen-termo-test').generate({ ...base, signature: validPngDataUrl });
    expect(r.pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
  it('rejeita PNG estruturalmente válido acima de 64 KiB antes de decodificar', async () => {
    const raw = Buffer.from(validPngDataUrl.split(',')[1], 'base64');
    const crc = (bytes: Buffer) => { let value = 0xffffffff; for (const byte of bytes) { value ^= byte; for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1; } return (value ^ 0xffffffff) >>> 0; };
    const data = Buffer.alloc(64 * 1024, 65); const type = Buffer.from('tEXt'); const length = Buffer.alloc(4); length.writeUInt32BE(data.length); const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc(Buffer.concat([type, data])));
    const oversized = `data:image/png;base64,${Buffer.concat([raw.subarray(0, -12), length, type, data, checksum, raw.subarray(-12)]).toString('base64')}`;
    await expect(new TermoPdfService('/tmp/kaizen-termo-test').generate({ ...base, signature: oversized })).rejects.toMatchObject({ status: 400 });
  });
  it.each([['deflate inválido', badDeflatePngDataUrl], ['CRC adulterado', badCrcPngDataUrl]])('PNG com %s => BadRequest sem erro não tratado', async (_n, signature) => {
    const uncaught = jest.fn(); process.on('uncaughtException', uncaught);
    try {
      await expect(new TermoPdfService('/tmp/kaizen-termo-test').generate({ ...base, signature })).rejects.toMatchObject({ status: 400 });
      await new Promise((r) => setTimeout(r, 200));
      expect(uncaught).not.toHaveBeenCalled();
    } finally { process.off('uncaughtException', uncaught); }
  });
});
