import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import { basename, extname, isAbsolute, resolve } from 'node:path';
import type { FileHandle } from 'node:fs/promises';
import { Prisma } from '@prisma/client';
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

  private unavailable() { return new ServiceUnavailableException('Armazenamento privado de documentos indisponível'); }

  private async root() {
    if (process.platform !== 'linux' || !this.storageRoot || !isAbsolute(this.storageRoot)) throw this.unavailable();
    try { return await fs.open(resolve(this.storageRoot), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW); } catch { throw this.unavailable(); }
  }

  private fdPath(parent: FileHandle, name: string) { return `/proc/self/fd/${parent.fd}/${name}`; }

  private async descend(root: FileHandle, parts: string[], create = false) {
    const handles = [root];
    try {
      for (const part of parts) {
        if (!/^(?:funcionarios|\.staging|[1-9]\d*)$/.test(part)) throw new Error('invalid directory');
        const parent = handles.at(-1)!;
        try { handles.push(await fs.open(this.fdPath(parent, part), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)); }
        catch (error: any) {
          if (!create || error?.code !== 'ENOENT') throw error;
          await fs.mkdir(this.fdPath(parent, part));
          handles.push(await fs.open(this.fdPath(parent, part), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW));
        }
      }
      return handles;
    } catch (error) { await Promise.all(handles.slice(1).map((handle) => handle.close())); throw error; }
  }

  private async close(handles: FileHandle[]) { await Promise.all(handles.reverse().map((handle) => handle.close())); }

  private keyParts(key: string) {
    const match = /^funcionarios\/([1-9]\d*)\/([1-9]\d*)\/([a-z0-9-]+\.(?:pdf|png|jpg))$/.exec(key);
    if (!match) throw new NotFoundException('Documento não encontrado');
    return { directories: ['funcionarios', match[1], match[2]], filename: match[3] };
  }

  private validate(file: Upload) {
    const type = TYPES.get(file?.mimetype);
    if (!file?.buffer?.length || file.size !== file.buffer.length || file.size > MAX_BYTES || basename(file.originalname) !== file.originalname || !type || extname(file.originalname) !== `.${type.extension}` || !type.signature(file.buffer)) throw new BadRequestException('Arquivo inválido');
    return type;
  }

  private key(restauranteId: number, funcionarioId: number, extension: string) { return `funcionarios/${restauranteId}/${funcionarioId}/${randomUUID()}.${extension}`; }

  private async removeRegular(parent: FileHandle, filename: string) {
    try { await fs.unlink(this.fdPath(parent, filename)); } catch { /* cleanup is best effort */ }
  }

  async enviar(restauranteId: number, funcionarioId: number, atorId: number, file: Upload) {
    const type = this.validate(file);
    const root = await this.root();
    let staging: FileHandle[] | undefined; let target: FileHandle[] | undefined;
    let staged: string | undefined; let destination: string | undefined;
    try {
      const funcionario = await this.prisma.usuario.findFirst({ where: { id: funcionarioId, restauranteId, role: 'COLLABORATOR' }, select: { id: true } });
      if (!funcionario) throw new NotFoundException('Funcionário não encontrado para este restaurante');

      const storageKey = this.key(restauranteId, funcionarioId, type.extension); staged = randomUUID(); destination = storageKey.split('/').at(-1)!;
      // ponytail: Linux /proc fd paths emulate openat; fail closed elsewhere until Node exposes dirfd APIs.
      try { staging = await this.descend(root, ['.staging'], true); target = await this.descend(root, ['funcionarios', String(restauranteId), String(funcionarioId)], true); } catch { throw this.unavailable(); }
      await fs.writeFile(this.fdPath(staging.at(-1)!, staged!), file.buffer, { flag: 'wx' });
      await fs.rename(this.fdPath(staging.at(-1)!, staged!), this.fdPath(target.at(-1)!, destination!));
      const documento = await this.prisma.$transaction(async (tx) => {
        const created = await tx.documentoFuncionario.create({ data: { restauranteId, funcionarioId, enviadoPorId: atorId, storageKey, nome: basename(file.originalname).slice(0, 180), mimeType: file.mimetype, tamanho: file.size, sha256: createHash('sha256').update(file.buffer).digest('hex') } });
        await tx.appLog.create({ data: { acao: 'DOCUMENTO_FUNCIONARIO_ENVIADO', entidade: 'DocumentoFuncionario', entidadeId: created.id, restauranteId, usuarioId: atorId, detalhes: { funcionarioId, mimeType: created.mimeType, tamanho: created.tamanho } } });
        return created;
      });
      return this.publico(documento);
    } catch (error) {
      if (staging && staged) await this.removeRegular(staging.at(-1)!, staged);
      if (target && destination) await this.removeRegular(target.at(-1)!, destination);
      throw error;
    } finally {
      if (target) await this.close(target.slice(1));
      if (staging) await this.close(staging.slice(1));
      await root.close();
    }
  }

  async listar(restauranteId: number, funcionarioId: number, prisma: PrismaService | Prisma.TransactionClient = this.prisma) {
    const root = await this.root(); await root.close();
    const funcionario = await prisma.usuario.findFirst({ where: { id: funcionarioId, restauranteId, role: 'COLLABORATOR' }, select: { id: true } });
    if (!funcionario) throw new NotFoundException('Funcionário não encontrado para este restaurante');
    return (await prisma.documentoFuncionario.findMany({ where: { restauranteId, funcionarioId }, select: { id: true, nome: true, mimeType: true, tamanho: true, criadoEm: true }, orderBy: { criadoEm: 'desc' } })).map((d) => this.publico(d));
  }

  async obter(restauranteId: number, funcionarioId: number, documentoId: number, atorId: number, prisma: PrismaService | Prisma.TransactionClient = this.prisma) {
    const root = await this.root();
    let documento: { id: number; storageKey: string; nome: string; mimeType: string; sha256: string }; let bytes: Buffer; let handles: FileHandle[] | undefined;
    try {
      const found = await prisma.documentoFuncionario.findFirst({ where: { id: documentoId, restauranteId, funcionarioId }, select: { id: true, storageKey: true, nome: true, mimeType: true, sha256: true } });
      if (!found) throw new NotFoundException('Documento não encontrado');
      documento = found;
      try {
        const { directories, filename } = this.keyParts(documento.storageKey); handles = await this.descend(root, directories);
        const handle = await fs.open(this.fdPath(handles.at(-1)!, filename), constants.O_RDONLY | constants.O_NOFOLLOW);
        try { if (!(await handle.stat()).isFile()) throw new Error('not regular'); bytes = await handle.readFile(); if (createHash('sha256').update(bytes).digest('hex') !== documento.sha256) throw new Error('checksum mismatch'); } finally { await handle.close(); }
      } catch (error) {
        if (error instanceof NotFoundException) throw error;
        throw new NotFoundException('Documento não encontrado');
      }
    } finally {
      if (handles) await this.close(handles.slice(1));
      await root.close();
    }
    await prisma.appLog.create({ data: { acao: 'DOCUMENTO_FUNCIONARIO_ACESSADO', entidade: 'DocumentoFuncionario', entidadeId: documento.id, restauranteId, usuarioId: atorId, detalhes: { funcionarioId } } });
    return { bytes, nome: documento.nome, mimeType: documento.mimeType, sha256: documento.sha256 };
  }

  private publico(d: { id: number; nome: string; mimeType: string; tamanho: number; criadoEm: Date }) { return { id: d.id, nome: d.nome, tipo: d.mimeType, tamanho: d.tamanho, criadoEm: d.criadoEm }; }
}
