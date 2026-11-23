import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { PrismaService } from '../../prisma/prisma.service';

type Upload = Pick<Express.Multer.File, 'originalname' | 'mimetype' | 'size' | 'buffer'>;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Map<string, { extension: string; signature: (buffer: Buffer) => boolean }>([
  ['application/pdf', { extension: 'pdf', signature: (b) => b.subarray(0, 5).toString() === '%PDF-' }],
  ['image/png', { extension: 'png', signature: (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) }],
  ['image/jpeg', { extension: 'jpg', signature: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff }],
]);

@Injectable()
export class DocumentosFuncionarioService {
  constructor(private readonly prisma: PrismaService, @Inject('PRIVATE_DOCUMENT_STORAGE') private readonly configuredStorageRoot?: string) {}

  private get storageRoot() { return this.configuredStorageRoot ?? process.env.PRIVATE_DOCUMENT_STORAGE; }

  private async root() {
    if (!this.storageRoot || !isAbsolute(this.storageRoot)) throw new ServiceUnavailableException('Armazenamento privado de documentos indisponível');
    const root = resolve(this.storageRoot);
    try { await access(root); if (!(await stat(root)).isDirectory()) throw new Error('not dir'); } catch { throw new ServiceUnavailableException('Armazenamento privado de documentos indisponível'); }
    return root;
  }

  private validate(file: Upload) {
    const type = TYPES.get(file?.mimetype);
    if (!file?.buffer?.length || file.size !== file.buffer.length || file.size > MAX_BYTES || basename(file.originalname) !== file.originalname || !type?.signature(file.buffer)) throw new BadRequestException('Arquivo inválido');
    return type;
  }

  private key(restauranteId: number, funcionarioId: number, extension: string) { return `funcionarios/${restauranteId}/${funcionarioId}/${randomUUID()}.${extension}`; }
  private path(root: string, key: string) {
    const path = resolve(root, key);
    if (isAbsolute(key) || !path.startsWith(`${root}/`)) throw new NotFoundException('Documento inválido');
    return path;
  }

  async enviar(restauranteId: number, funcionarioId: number, atorId: number, file: Upload) {
    const root = await this.root();
    const type = this.validate(file);
    const funcionario = await this.prisma.usuario.findFirst({ where: { id: funcionarioId, restauranteId, role: 'COLLABORATOR' }, select: { id: true } });
    if (!funcionario) throw new NotFoundException('Funcionário não encontrado para este restaurante');
    const storageKey = this.key(restauranteId, funcionarioId, type.extension);
    const destination = this.path(root, storageKey);
    const staging = this.path(root, `.staging/${randomUUID()}`);
    await mkdir(join(root, '.staging'), { recursive: true }); await mkdir(resolve(destination, '..'), { recursive: true });
    await writeFile(staging, file.buffer, { flag: 'wx' });
    try {
      await rename(staging, destination);
      const documento = await this.prisma.documentoFuncionario.create({ data: { restauranteId, funcionarioId, enviadoPorId: atorId, storageKey, nome: basename(file.originalname).slice(0, 180) || 'documento', mimeType: file.mimetype, tamanho: file.size, sha256: createHash('sha256').update(file.buffer).digest('hex') } });
      await this.prisma.appLog.create({ data: { acao: 'DOCUMENTO_FUNCIONARIO_ENVIADO', entidade: 'DocumentoFuncionario', entidadeId: documento.id, restauranteId, usuarioId: atorId, detalhes: { funcionarioId, mimeType: documento.mimeType, tamanho: documento.tamanho } } });
      return this.publico(documento);
    } catch (error) { await rm(destination, { force: true }); throw error; }
  }

  async listar(restauranteId: number, funcionarioId: number) {
    await this.root();
    const funcionario = await this.prisma.usuario.findFirst({ where: { id: funcionarioId, restauranteId, role: 'COLLABORATOR' }, select: { id: true } });
    if (!funcionario) throw new NotFoundException('Funcionário não encontrado para este restaurante');
    return (await this.prisma.documentoFuncionario.findMany({ where: { restauranteId, funcionarioId }, select: { id: true, nome: true, mimeType: true, tamanho: true, criadoEm: true }, orderBy: { criadoEm: 'desc' } })).map((d) => ({ id: d.id, nome: d.nome, tipo: d.mimeType, tamanho: d.tamanho, criadoEm: d.criadoEm }));
  }

  async obter(restauranteId: number, funcionarioId: number, documentoId: number, atorId: number) {
    const root = await this.root();
    const documento = await this.prisma.documentoFuncionario.findFirst({ where: { id: documentoId, restauranteId, funcionarioId }, select: { id: true, storageKey: true, nome: true, mimeType: true, sha256: true } });
    if (!documento) throw new NotFoundException('Documento não encontrado');
    let bytes: Buffer;
    try { bytes = await readFile(this.path(root, documento.storageKey)); } catch { throw new NotFoundException('Documento não encontrado'); }
    await this.prisma.appLog.create({ data: { acao: 'DOCUMENTO_FUNCIONARIO_ACESSADO', entidade: 'DocumentoFuncionario', entidadeId: documento.id, restauranteId, usuarioId: atorId, detalhes: { funcionarioId } } });
    return { bytes, nome: documento.nome, mimeType: documento.mimeType, sha256: documento.sha256 };
  }

  private publico(d: { id: number; nome: string; mimeType: string; tamanho: number; criadoEm: Date }) { return { id: d.id, nome: d.nome, tipo: d.mimeType, tamanho: d.tamanho, criadoEm: d.criadoEm }; }
}
