import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';
import { AceiteTermoEpiService } from './aceite-termo-epi.service';

describe('AceiteTermoEpiService', () => {
  const prisma = { entregaEpi: { findFirst: jest.fn(), updateMany: jest.fn() }, termoResponsabilidade: { findFirst: jest.fn() }, aceiteTermoEpi: { findFirst: jest.fn(), create: jest.fn() }, entregaEpiEvento: { create: jest.fn() }, aceiteTermoEpiReautenticacaoLimite: { findUnique: jest.fn(), upsert: jest.fn() }, usuario: { findFirst: jest.fn() }, appLog: { create: jest.fn() }, $executeRaw: jest.fn(), $transaction: jest.fn() } as any;
  const pdf = { generate: jest.fn(), stage: jest.fn(), promote: jest.fn(), discard: jest.fn(), remove: jest.fn() } as any;
  const service = new AceiteTermoEpiService(prisma, pdf);
  const entrega = { id: 9, funcionarioId: 7, status: 'PENDENTE', statusAceite: 'PENDENTE', statusFisico: 'ENTREGUE', funcionario: { nome: 'Ana' }, itens: [{ materialNomeSnapshot: 'Capacete', categoriaSnapshot: 'EPI', quantidade: '1', valorReferenciaSnapshot: '37.00', retornavelSnapshot: true, varianteSnapshot: '{"tamanho":"M"}' }] };
  const generated = { storageKey: 'termos/a.pdf', snapshot: '{}', snapshotHash: 'b', signatureHash: 'c', documentHash: 'd', pdfHash: 'e', pdf: Buffer.from('pdf') };
  const staged = { ...generated, stagingKey: '.staging/a.pdf' };
  const termoHash = 'a'.repeat(64);
  const input = { termoId: 2, assinatura: 'png', metodo: 'ASSINATURA_DESENHADA' as const, lido: true, hashTermo: termoHash };
  const drawingPayloadHash = createHash('sha256').update(JSON.stringify({ metodo: 'ASSINATURA_DESENHADA', termoId: 2, hashTermo: termoHash, lido: true, assinaturaHash: createHash('sha256').update('png').digest('hex') })).digest('hex');
  beforeEach(() => { jest.resetAllMocks(); prisma.$transaction.mockImplementation((fn: any) => fn(prisma)); prisma.entregaEpi.findFirst.mockResolvedValue(entrega); prisma.termoResponsabilidade.findFirst.mockResolvedValue({ id: 2, versao: '1', texto: 'Texto', hashTermo: termoHash }); pdf.generate.mockResolvedValue(generated); pdf.stage.mockResolvedValue(staged); prisma.entregaEpi.updateMany.mockResolvedValue({ count: 1 }); prisma.aceiteTermoEpi.create.mockResolvedValue({ id: 1, hashPayload: drawingPayloadHash }); prisma.aceiteTermoEpiReautenticacaoLimite.findUnique.mockResolvedValue(null); });
  it('vincula aceite ao destinatário, snapshot e evento desenhado', async () => { await expect(service.aceitar(3, 7, 9, input)).resolves.toMatchObject({ id: 1 }); expect(pdf.generate).toHaveBeenCalledWith(expect.objectContaining({ itens: [expect.objectContaining({ valorReferencia: '37.00' })], metodo: 'ASSINATURA_DESENHADA' })); expect(prisma.entregaEpiEvento.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tipo: 'ACEITE_ELETRONICO' }) })); });
  it('aceita senha válida sem passá-la a PDF, evento ou log', async () => { const senha = 'segredo-do-colaborador'; prisma.usuario.findFirst.mockResolvedValue({ id: 7, senha: await bcrypt.hash(senha, 4) }); await expect(service.aceitar(3, 7, 9, { termoId: 2, metodo: 'REAUTENTICACAO_SENHA', senha, lido: true, hashTermo: termoHash })).resolves.toMatchObject({ id: 1 }); expect(pdf.generate).toHaveBeenCalledWith(expect.objectContaining({ signature: undefined, metodo: 'REAUTENTICACAO_SENHA' })); expect(prisma.entregaEpiEvento.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tipo: 'ACEITE_TERMO_REAUTENTICADO' }) })); expect(JSON.stringify(prisma.appLog.create.mock.calls)).not.toContain(senha); });
  it('senha inválida não cria aceite', async () => { prisma.usuario.findFirst.mockResolvedValue({ id: 7, senha: await bcrypt.hash('outra', 4) }); await expect(service.aceitar(3, 7, 9, { termoId: 2, metodo: 'REAUTENTICACAO_SENHA', senha: 'incorreta', lido: true, hashTermo: termoHash })).rejects.toBeInstanceOf(UnauthorizedException); expect(prisma.aceiteTermoEpi.create).not.toHaveBeenCalled(); });
  it('na quinta falha retorna 429 com lock persistente', async () => { prisma.aceiteTermoEpiReautenticacaoLimite.findUnique.mockResolvedValue({ falhas: 4, janelaIniciadaEm: new Date(), bloqueadoAte: null }); prisma.usuario.findFirst.mockResolvedValue({ id: 7, senha: await bcrypt.hash('outra', 4) }); await expect(service.aceitar(3, 7, 9, { termoId: 2, metodo: 'REAUTENTICACAO_SENHA', senha: 'x', lido: true, hashTermo: termoHash })).rejects.toMatchObject({ status: 429 }); expect(prisma.$executeRaw).toHaveBeenCalled(); expect(prisma.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'ACEITE_TERMO_REAUTENTICACAO_BLOQUEADO' }) })); });
  it('rejeita outra pessoa antes de consultar senha', async () => { prisma.entregaEpi.findFirst.mockResolvedValue(null); await expect(service.aceitar(3, 8, 9, { termoId: 2, metodo: 'REAUTENTICACAO_SENHA', senha: 'x', lido: true, hashTermo: termoHash })).rejects.toBeInstanceOf(ForbiddenException); expect(prisma.usuario.findFirst).not.toHaveBeenCalled(); });
  it('reexecuta somente payload idêntico', async () => { prisma.aceiteTermoEpi.findFirst.mockResolvedValue({ id: 1, hashPayload: drawingPayloadHash }); await expect(service.aceitar(3, 7, 9, input)).resolves.toEqual({ id: 1, hashPayload: drawingPayloadHash }); prisma.aceiteTermoEpi.findFirst.mockResolvedValue({ id: 1, hashPayload: 'outro' }); await expect(service.aceitar(3, 7, 9, input)).rejects.toBeInstanceOf(ConflictException); });
  it('reexecuta assinatura desenhada registrada com hash legado', async () => {
    const legacyHash = createHash('sha256').update(JSON.stringify({ termoId: 2, hashTermo: termoHash, lido: true, assinatura: 'png' })).digest('hex');
    prisma.aceiteTermoEpi.findFirst.mockResolvedValue({ id: 1, hashPayload: legacyHash });
    await expect(service.aceitar(3, 7, 9, input)).resolves.toEqual({ id: 1, hashPayload: legacyHash });
    prisma.usuario.findFirst.mockResolvedValue({ id: 7, senha: await bcrypt.hash('x', 4) });
    await expect(service.aceitar(3, 7, 9, { ...input, metodo: 'REAUTENTICACAO_SENHA', assinatura: undefined, senha: 'x' })).rejects.toBeInstanceOf(ConflictException);
  });
  it('descarta staging quando a transação falha, sem promover PDF órfão', async () => {
    prisma.$transaction.mockRejectedValue({ code: 'P2002' });
    prisma.aceiteTermoEpi.findFirst.mockResolvedValue(null);
    await expect(service.aceitar(3, 7, 9, input)).rejects.toBeInstanceOf(ConflictException);
    expect(pdf.discard).toHaveBeenCalledWith(staged);
    expect(pdf.promote).not.toHaveBeenCalled();
  });
  it('descarta staging quando perde corrida para aceite diferente', async () => {
    prisma.$transaction.mockRejectedValue({ code: 'P2002' });
    prisma.aceiteTermoEpi.findFirst.mockResolvedValueOnce(null).mockResolvedValue({ id: 2, hashPayload: 'outro' });
    await expect(service.aceitar(3, 7, 9, input)).rejects.toBeInstanceOf(ConflictException);
    expect(pdf.discard).toHaveBeenCalledWith(staged);
    expect(pdf.promote).not.toHaveBeenCalled();
  });
  it.each([['zero', '0'], ['NULL', null]])('bloqueia termo para snapshot histórico %s sem gerar PDF', async (_caso, valorReferenciaSnapshot) => {
    prisma.entregaEpi.findFirst.mockResolvedValue({ ...entrega, itens: [{ ...entrega.itens[0], valorReferenciaSnapshot }] });
    await expect(service.aceitar(3, 7, 9, input)).rejects.toMatchObject({ status: 409 });
    expect(pdf.generate).not.toHaveBeenCalled();
  });
  it('rejeita ciência ausente e hash de termo divergente', async () => {
    await expect(service.aceitar(3, 7, 9, { ...input, lido: false })).rejects.toMatchObject({ status: 400 });
    await expect(service.aceitar(3, 7, 9, { ...input, hashTermo: 'b'.repeat(64) })).rejects.toMatchObject({ status: 409 });
  });
});
