import { BadRequestException, Controller, Get, Param, ParseIntPipe, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { Response } from 'express';
import { CurrentUser, Modulo, Roles, TenantId } from '../../common/decorators';
import { ModuloGuard, RolesGuard, TenantGuard } from '../../common/guards';
import { DocumentosFuncionarioService } from './documentos-funcionario.service';
import { ProntuariosService } from './prontuarios.service';

@ApiTags('Admin — Prontuários')
@Controller('v1/admin/prontuarios')
@Modulo('moduloFuncionarios')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
@Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
@ApiBearerAuth()
export class ProntuariosController {
  constructor(private readonly service: ProntuariosService, private readonly documentos: DocumentosFuncionarioService) {}

  @Get(':funcionarioId')
  @ApiOperation({ summary: 'Consultar prontuário funcional do funcionário do restaurante selecionado' })
  consultar(@TenantId() restauranteId: number, @Param('funcionarioId', ParseIntPipe) funcionarioId: number) { return this.service.consultar(restauranteId, funcionarioId); }

  @Get(':funcionarioId/documentos')
  listarDocumentos(@TenantId() restauranteId: number, @Param('funcionarioId', ParseIntPipe) funcionarioId: number) { return this.documentos.listar(restauranteId, funcionarioId); }

  @Post(':funcionarioId/documentos')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  enviarDocumento(@TenantId() restauranteId: number, @CurrentUser('id') atorId: number, @Param('funcionarioId', ParseIntPipe) funcionarioId: number, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('Arquivo não enviado');
    return this.documentos.enviar(restauranteId, funcionarioId, atorId, file);
  }

  @Get(':funcionarioId/documentos/:documentoId')
  async baixarDocumento(@TenantId() restauranteId: number, @CurrentUser('id') atorId: number, @Param('funcionarioId', ParseIntPipe) funcionarioId: number, @Param('documentoId', ParseIntPipe) documentoId: number, @Res() res: Response) {
    const documento = await this.documentos.obter(restauranteId, funcionarioId, documentoId, atorId);
    res.set({ 'Content-Type': documento.mimeType, 'Content-Disposition': `attachment; filename="documento-${documentoId}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Document-Hash': documento.sha256 });
    res.send(documento.bytes);
  }
}
