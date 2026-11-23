import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import { mkdtemp, mkdir, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocumentosFuncionarioService } from './documentos-funcionario.service';

const pdf = Buffer.from('%PDF-1.7\n');
const upload = (overrides: Partial<any> = {}) => ({ originalname: 'atestado.pdf', mimetype: 'application/pdf', size: pdf.length, buffer: pdf, ...overrides });

describe('DocumentosFuncionarioService', () => {
  const prisma = { $transaction: jest.fn(), usuario: { findFirst: jest.fn() }, documentoFuncionario: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() }, appLog: { create: jest.fn() } } as any;
  let storage = '';

  beforeEach(async () => {
    jest.resetAllMocks(); storage = await mkdtemp(join(tmpdir(), 'documentos-funcionario-')); prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.documentoFuncionario.create.mockResolvedValue({ id: 11, nome: 'atestado.pdf', mimeType: 'application/pdf', tamanho: pdf.length, criadoEm: new Date('2026-11-23') });
    prisma.$transaction.mockImplementation(async (work: any) => work({ documentoFuncionario: prisma.documentoFuncionario, appLog: prisma.appLog }));
  });
  afterEach(async () => { jest.restoreAllMocks(); await rm(storage, { recursive: true, force: true }); });

  it('fecha diretório raiz quando consulta do funcionário falha no upload', async () => {
    const root = { fd: 42, close: jest.fn().mockResolvedValue(undefined) } as any;
    jest.spyOn(fs, 'open').mockResolvedValueOnce(root); prisma.usuario.findFirst.mockRejectedValueOnce(new Error('prisma'));
    await expect(new DocumentosFuncionarioService(prisma, storage).enviar(3, 7, 9, upload())).rejects.toThrow('prisma');
    expect(root.close).toHaveBeenCalledTimes(1);
  });

  it('fecha diretório raiz quando consulta do documento falha na leitura', async () => {
    const root = { fd: 42, close: jest.fn().mockResolvedValue(undefined) } as any;
    jest.spyOn(fs, 'open').mockResolvedValueOnce(root); prisma.documentoFuncionario.findFirst.mockRejectedValueOnce(new Error('prisma'));
    await expect(new DocumentosFuncionarioService(prisma, storage).obter(3, 7, 11, 9)).rejects.toThrow('prisma');
    expect(root.close).toHaveBeenCalledTimes(1);
  });

  it('nega upload sem armazenamento privado configurado antes de gravar metadados', async () => {
    const service = new DocumentosFuncionarioService(prisma, ''); await expect(service.enviar(3, 7, 9, upload())).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.documentoFuncionario.create).not.toHaveBeenCalled(); expect(prisma.appLog.create).not.toHaveBeenCalled();
  });

  it.each([upload({ originalname: '../segredo.pdf' }), upload({ originalname: 'atestado.png' }), upload({ mimetype: 'text/html', originalname: 'x.html' }), upload({ size: 5 * 1024 * 1024 + 1 }), upload({ buffer: Buffer.from('não é pdf'), size: 10 })])('rejeita tipo, extensão, tamanho ou conteúdo inválido sem gravar', async (file) => {
    const service = new DocumentosFuncionarioService(prisma, storage); await expect(service.enviar(3, 7, 9, file)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.usuario.findFirst).not.toHaveBeenCalled(); expect(prisma.documentoFuncionario.create).not.toHaveBeenCalled();
  });

  it.each(['root', '.staging', 'funcionarios/3/7'])('rejeita symlink em %s sem metadata ou blob', async (where) => {
    const outside = await mkdtemp(join(tmpdir(), 'documentos-fora-')); const root = where === 'root' ? join(storage, 'root-link') : storage;
    if (where === 'root') await symlink(outside, root); else { await rm(join(storage, where), { recursive: true, force: true }); await mkdir(join(storage, where, '..'), { recursive: true }); await symlink(outside, join(storage, where)); }
    const service = new DocumentosFuncionarioService(prisma, root); await expect(service.enviar(3, 7, 9, upload())).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.documentoFuncionario.create).not.toHaveBeenCalled(); expect(prisma.appLog.create).not.toHaveBeenCalled(); await rm(outside, { recursive: true, force: true });
  });

  it.each(['mkdir', 'writeFile', 'rename', 'metadata', 'log'] as const)('limpa staging/blob e metadata quando %s falha', async (failure) => {
    const service = new DocumentosFuncionarioService(prisma, storage);
    if (failure === 'mkdir') jest.spyOn(fs, 'mkdir').mockRejectedValueOnce(new Error('mkdir'));
    if (failure === 'writeFile') jest.spyOn(fs, 'writeFile').mockRejectedValueOnce(new Error('write'));
    if (failure === 'rename') jest.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('rename'));
    if (failure === 'metadata') prisma.documentoFuncionario.create.mockRejectedValueOnce(new Error('metadata'));
    if (failure === 'log') prisma.appLog.create.mockRejectedValueOnce(new Error('log'));
    await expect(service.enviar(3, 7, 9, upload())).rejects.toThrow();
    expect(prisma.documentoFuncionario.create).toHaveBeenCalledTimes(['metadata', 'log'].includes(failure) ? 1 : 0); expect(prisma.appLog.create).toHaveBeenCalledTimes(failure === 'log' ? 1 : 0);
    expect(await readdir(storage, { recursive: true })).not.toContain(expect.stringMatching(/^[^.].*\.(pdf|png|jpg|jpeg)$/));
  });

  it('mantém metadados privados, tenant scoped e audita upload', async () => {
    const service = new DocumentosFuncionarioService(prisma, storage);
    await expect(service.enviar(3, 7, 9, upload())).resolves.toEqual({ id: 11, nome: 'atestado.pdf', tipo: 'application/pdf', tamanho: pdf.length, criadoEm: new Date('2026-11-23') });
    expect(prisma.usuario.findFirst).toHaveBeenCalledWith({ where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' }, select: { id: true } }); const data = prisma.documentoFuncionario.create.mock.calls[0][0].data;
    expect(data.storageKey).toMatch(/^funcionarios\/3\/7\/[0-9a-f-]+\.pdf$/); expect(data.nome).toBe('atestado.pdf'); expect(JSON.stringify(data)).not.toContain(storage);
    expect(prisma.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'DOCUMENTO_FUNCIONARIO_ENVIADO', restauranteId: 3, usuarioId: 9 }) })); expect(await readdir(join(storage, 'funcionarios', '3', '7'))).toHaveLength(1);
  });

  it('nega leitura com chave traversal ou symlink e não expõe caminho bruto', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'documentos-fora-')); await mkdir(join(storage, 'funcionarios'), { recursive: true });
    prisma.documentoFuncionario.findFirst.mockResolvedValue({ id: 11, storageKey: '../segredo.pdf', nome: 'x.pdf', mimeType: 'application/pdf', sha256: 'a' }); const service = new DocumentosFuncionarioService(prisma, storage);
    await expect(service.obter(3, 7, 11, 9)).rejects.toBeInstanceOf(NotFoundException);
    prisma.documentoFuncionario.findFirst.mockResolvedValue({ id: 11, storageKey: 'funcionarios/3/7/x.pdf', nome: 'x.pdf', mimeType: 'application/pdf', sha256: 'a' }); await mkdir(join(storage, 'funcionarios', '3', '7'), { recursive: true }); await symlink(join(outside, 'x.pdf'), join(storage, 'funcionarios', '3', '7', 'x.pdf'));
    await expect(service.obter(3, 7, 11, 9)).rejects.toBeInstanceOf(NotFoundException); expect(prisma.appLog.create).not.toHaveBeenCalled(); await rm(outside, { recursive: true, force: true });
  });

  it('rejeita symlink em diretório intermediário sem auditar', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'documentos-fora-')); await mkdir(join(storage, 'funcionarios'), { recursive: true }); await mkdir(join(outside, '7'), { recursive: true }); await fs.writeFile(join(outside, '7', 'x.pdf'), pdf);
    await symlink(outside, join(storage, 'funcionarios', '3'));
    prisma.documentoFuncionario.findFirst.mockResolvedValue({ id: 11, storageKey: 'funcionarios/3/7/x.pdf', nome: 'x.pdf', mimeType: 'application/pdf', sha256: 'a' });
    await expect(new DocumentosFuncionarioService(prisma, storage).obter(3, 7, 11, 9)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.appLog.create).not.toHaveBeenCalled(); await rm(outside, { recursive: true, force: true });
  });

  it('abre blob regular por descritor sem caminho bruto', async () => {
    const path = join(storage, 'funcionarios', '3', '7', 'x.pdf'); await mkdir(join(storage, 'funcionarios', '3', '7'), { recursive: true }); await fs.writeFile(path, pdf);
    prisma.documentoFuncionario.findFirst.mockResolvedValue({ id: 11, storageKey: 'funcionarios/3/7/x.pdf', nome: 'x.pdf', mimeType: 'application/pdf', sha256: createHash('sha256').update(pdf).digest('hex') });
    const realOpen = fs.open; const openSpy = jest.spyOn(fs, 'open').mockImplementation((...args: any[]) => realOpen(...args as [any, any]));
    await expect(new DocumentosFuncionarioService(prisma, storage).obter(3, 7, 11, 9)).resolves.toMatchObject({ bytes: pdf });
    expect(openSpy.mock.calls.slice(1).every(([path]) => /^\/proc\/self\/fd\/\d+\//.test(String(path)))).toBe(true);
    expect(openSpy).toHaveBeenCalledWith(expect.stringMatching(/^\/proc\/self\/fd\/\d+\/x\.pdf$/), constants.O_RDONLY | constants.O_NOFOLLOW);
  });

  it('rejeita blob cujo hash não confere', async () => {
    await mkdir(join(storage, 'funcionarios', '3', '7'), { recursive: true }); await fs.writeFile(join(storage, 'funcionarios', '3', '7', 'x.pdf'), pdf);
    prisma.documentoFuncionario.findFirst.mockResolvedValue({ id: 11, storageKey: 'funcionarios/3/7/x.pdf', nome: 'x.pdf', mimeType: 'application/pdf', sha256: '0'.repeat(64) });
    await expect(new DocumentosFuncionarioService(prisma, storage).obter(3, 7, 11, 9)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.appLog.create).not.toHaveBeenCalled();
  });
});
