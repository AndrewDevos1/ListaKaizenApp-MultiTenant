import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, resolve } from 'node:path';
import { PrismaService } from '../../prisma/prisma.service';

type Upload = Pick<Express.Multer.File, 'originalname' | 'mimetype' | 'size' | 'buffer'>;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Map<string, { extension: string; signature: (buffer: Buffer) => boolean }>([
  ['application/pdf', { extension: 'pdf', signature: (b) => b.subarray(0, 5).toString() === '%PDF-' }],
  ['image/png', { extension: 'png', signature: (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 71, 13, 10, 26, 10])) }],
  ['image/jpeg', { extension: 'jpg', signature: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff }],
]);

@Injectable()
export class DocumentosFuncionarioService {
  constructor(private readonly prisma: PrismaService, @Inject('PRIVATE_DOCUMENT_STORAGE') private readonly configuredStorageRoot?: string) {}

  private get storageRoot() { return this.configuredStorageRoot ?? process.env.PRIVATE_DOCUMENT_STORAGE; }

  private async directory(path: string, create = false) {
    try {
      const entry = await lstat(path);
      if (entry.isSymbolicLink() || !entry.isDirectory()) throw new Error('unsafe directory');
    } catch (error: any) {
      if (error?.code !== 'ENOENT' || !create) throw new ServiceUnavailableException('Armazenamento privado de documentos indisponível');
      await mkdir(path, { recursive: true });
      const entry = await lstat(path);
      if (entry.isSymbolicLink() || !entry.isDirectory()) throw new ServiceUnavailableException('Armazenamento privado de documentos indisponível');
    }
  }

  private async root() {
    if (!this.storageRoot || !isAbsolute(this.storageRoot)) throw new ServiceUnavailableException('Armazenamento privado de documentos indisponível');
    const root = resolve(this.storageRoot);
    await this.directory(root);
    return root;
  }

  private validate(file: Upload) {
    const type = TYPES.get(file?.mimetype);
    if (!file?.buffer?.length || file.size !== file.buffer.length || file.size > MAX_BYTES || basename(file.originalname) !== file.originalname || !type || extname(file.originalname) !== `.${type.extension}` || !type.signature(file.buffer)) throw new BadRequestException('Arquivo inválido');
    return type;
  }

  private key(restauranteId: number, funcionarioId: number, extension: string) { return `funcionarios/${restauranteId}/${funcionarioId}/${randomUUID()}.${extension}`; }

  private path(root: string, key: string) {
    const path = resolve(root, key);
    if (isAbsolute(key) || !path.startsWith(`${root}/`)) throw new NotFoundException('Documento inválido');
    return path;
  }

  private async uploadDirectories(root: string, restauranteId: number, funcionarioId: number) {
    await this.directory(join(root, '.staging'), true);
    await this.directory(join(root, 'funcionarios'), true);
    await this.directory(join(root, 'funcionarios', String(restauranteId)), true);
    await this.directory(join(root, 'funcionarios', String(restauranteId), String(funcionarioId)), true);
  }

  private async removeRegular(path: string) {
    try { if ((await lstat(path)).isFile()) await rm(path, { force: true }); } catch { /* cleanup is best effort */ }
  }

  private async regularPath(root: string, key: string) {
    // ponytail: Node lacks openat-style directory descriptors; inspect components, then O_NOFOLLOW secures the file open.
    const path = this.path(root, key);
    let component = root;
    for (const part of key.split('/').slice(0, -1)) {
      component = join(component, part);
      try { if ((await lstat(component)).isSymbolicLink()) throw new Error('symlink'); } catch { throw new NotFoundException('Documento não encontrado'); }
    }
    try { if ((await lstat(path)).isSymbolicLink()) throw new Error('symlink'); } catch { throw new NotFoundException('Documento não encontrado'); }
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
    try {
      await this.uploadDirectories(root, restauranteId, funcionarioId);
      await writeFile(staging, file.buffer, { flag: 'wx' });
      await rename(staging, destination);
      const documento = await this.prisma.$transaction(async (tx) => {
        const created = await tx.documentoFuncionario.create({ data: { restauranteId, funcionarioId, enviadoPorId: atorId, storageKey, nome: basename(file.originalname).slice(0, 180), mimeType: file.mimetype, tamanho: file.size, sha256: createHash('sha256').update(file.buffer).digest('hex') } });
        await tx.appLog.create({ data: { acao: 'DOCUMENTO_FUNCIONARIO_ENVIADO', entidade: 'DocumentoFuncionario', entidadeId: created.id, restauranteId, usuarioId: atorId, detalhes: { funcionarioId, mimeType: created.mimeType, tamanho: created.tamanho } } });
        return created;
      });
      return this.publico(documento);
    } catch (error) {
      await this.removeRegular(staging);
      await this.removeRegular(destination);
      throw error;
    }
  }

  async listar(restauranteId: number, funcionarioId: number) {
    await this.root();
    const funcionario = await this.prisma.usuario.findFirst({ where: { id: funcionarioId, restauranteId, role: 'COLLABORATOR' }, select: { id: true } });
    if (!funcionario) throw new NotFoundException('Funcionário não encontrado para este restaurante');
    return (await this.prisma.documentoFuncionario.findMany({ where: { restauranteId, funcionarioId }, select: { id: true, nome: true, mimeType: true, tamanho: true, criadoEm: true }, orderBy: { criadoEm: 'desc' } })).map((d) => this.publico(d));
  }

  async obter(restauranteId: number, funcionarioId: number, documentoId: number, atorId: number) {
    const root = await this.root();
    const documento = await this.prisma.documentoFuncionario.findFirst({ where: { id: documentoId, restauranteId, funcionarioId }, select: { id: true, storageKey: true, nome: true, mimeType: true, sha256: true } });
    if (!documento) throw new NotFoundException('Documento não encontrado');
    const path = await this.regularPath(root, documento.storageKey);
    let bytes: Buffer;
    try {
      const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        if (!(await handle.stat()).isFile()) throw new Error('not regular');
        bytes = await handle.readFile();
      } finally { await handle.close(); }
    } catch { throw new NotFoundException('Documento não encontrado'); }
    await this.prisma.appLog.create({ data: { acao: 'DOCUMENTO_FUNCIONARIO_ACESSADO', entidade: 'DocumentoFuncionario', entidadeId: documento.id, restauranteId, usuarioId: atorId, detalhes: { funcionarioId } } });
    return { bytes, nome: documento.nome, mimeType: documento.mimeType, sha256: documento.sha256 };
  }

  private publico(d: { id: number; nome: string; mimeType: string; tamanho: number; criadoEm: Date }) { return { id: d.id, nome: d.nome, tipo: d.mimeType, tamanho: d.tamanho, criadoEm: d.criadoEm }; }
}
