import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { mkdtemp, mkdir, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocumentosFuncionarioService } from './documentos-funcionario.service';

const pdf = Buffer.from('%PDF-1.7\n');
const upload = (overrides: Partial<any> = {}) => ({ originalname: 'atestado.pdf', mimetype: 'application/pdf', size: pdf.length, buffer: pdf, ...overrides });

describe('DocumentosFuncionarioService', () => {
  const prisma = { usuario: { findFirst: jest.fn() }, documentoFuncionario: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() }, appLog: { create: jest.fn() } } as any;
  let storage = '';

  beforeEach(async () => { jest.resetAllMocks(); storage = await mkdtemp(join(tmpdir(), 'documentos-funcionario-')); prisma.usuario.findFirst.mockResolvedValue({ id: 7 }); });
  afterEach(async () => { await rm(storage, { recursive: true, force: true }); });

  it('nega upload sem armazenamento privado configurado antes de gravar metadados', async () => {
    const service = new DocumentosFuncionarioService(prisma, '');
    await expect(service.enviar(3, 7, 9, upload())).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.documentoFuncionario.create).not.toHaveBeenCalled();
    expect(prisma.appLog.create).not.toHaveBeenCalled();
  });

  it.each([
    upload({ originalname: '../segredo.pdf' }),
    upload({ mimetype: 'text/html', originalname: 'x.html' }),
    upload({ size: 5 * 1024 * 1024 + 1 }),
    upload({ buffer: Buffer.from('não é pdf'), size: 10 }),
  ])('rejeita tipo, tamanho ou conteúdo inválido sem gravar', async (file) => {
    const service = new DocumentosFuncionarioService(prisma, storage);
    await expect(service.enviar(3, 7, 9, file)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
    expect(prisma.documentoFuncionario.create).not.toHaveBeenCalled();
  });

  it('mantém metadados privados, tenant scoped e audita upload', async () => {
    prisma.documentoFuncionario.create.mockResolvedValue({ id: 11, nome: 'atestado.pdf', mimeType: 'application/pdf', tamanho: pdf.length, criadoEm: new Date('2026-11-23') });
    const service = new DocumentosFuncionarioService(prisma, storage);
    await expect(service.enviar(3, 7, 9, upload())).resolves.toEqual({ id: 11, nome: 'atestado.pdf', tipo: 'application/pdf', tamanho: pdf.length, criadoEm: new Date('2026-11-23') });
    expect(prisma.usuario.findFirst).toHaveBeenCalledWith({ where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' }, select: { id: true } });
    const data = prisma.documentoFuncionario.create.mock.calls[0][0].data;
    expect(data.storageKey).toMatch(/^funcionarios\/3\/7\/[0-9a-f-]+\.pdf$/);
    expect(data.nome).toBe('atestado.pdf');
    expect(JSON.stringify(data)).not.toContain(storage);
    expect(prisma.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'DOCUMENTO_FUNCIONARIO_ENVIADO', restauranteId: 3, usuarioId: 9 }) }));
    expect(await readdir(join(storage, 'funcionarios', '3', '7'))).toHaveLength(1);
  });

  it('nega leitura com chave traversal e não expõe caminho bruto', async () => {
    await mkdir(join(storage, 'funcionarios'), { recursive: true });
    prisma.documentoFuncionario.findFirst.mockResolvedValue({ id: 11, storageKey: '../segredo.pdf', nome: 'x.pdf', mimeType: 'application/pdf', sha256: 'a' });
    const service = new DocumentosFuncionarioService(prisma, storage);
    await expect(service.obter(3, 7, 11, 9)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.appLog.create).not.toHaveBeenCalled();
  });
});
