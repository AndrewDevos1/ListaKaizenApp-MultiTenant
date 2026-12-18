import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UsuariosService } from './usuarios.service';
import { FilterUsuariosDto } from './dto/filter-usuarios.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpdateUsuarioDto } from './dto/update-usuario.dto';
import { CriarUsuarioDto } from './dto/criar-usuario.dto';
import { AlterarSenhaDto } from './dto/alterar-senha.dto';
import { CurrentUser, Roles, TenantId } from '../../common/decorators';
import { RolesGuard, TenantGuard } from '../../common/guards';

@ApiTags('Admin — Usuarios')
@Controller('v1/admin/usuarios')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard)
@ApiBearerAuth()
export class UsuariosController {
  constructor(private usuariosService: UsuariosService) {}

  @Get('amigo-secreto/funcionarios')
  @Roles('ADMIN' as any)
  participantesAmigoSecreto(@TenantId() restauranteId: number, @CurrentUser() actor: any) {
    return this.usuariosService.participantesAmigoSecreto(restauranteId, actor);
  }

  @Get()
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Listar usuários do restaurante' })
  findAll(
    @TenantId() restauranteId: number,
    @Query() filter: FilterUsuariosDto,
  ) {
    return this.usuariosService.findAll(restauranteId, filter);
  }

  @Put(':id/aprovar')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Aprovar usuário' })
  aprovar(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser() operator: any,
  ) {
    return this.usuariosService.aprovar(id, restauranteId, operator);
  }

  @Put(':id/desativar')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Desativar usuário' })
  desativar(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser() operator: any,
  ) {
    return this.usuariosService.desativar(id, restauranteId, operator);
  }

  @Put(':id/role')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Atualizar role do usuário' })
  updateRole(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser() operator: any,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.usuariosService.updateRole(id, restauranteId, dto, operator);
  }

  @Put(':id')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Editar dados do usuário' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser() operator: any,
    @Body() dto: UpdateUsuarioDto,
  ) {
    return this.usuariosService.update(id, restauranteId, dto, operator);
  }

  @Post()
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Criar usuário diretamente' })
  criar(
    @TenantId() restauranteId: number,
    @CurrentUser() operator: any,
    @Body() dto: CriarUsuarioDto,
  ) {
    return this.usuariosService.criar(restauranteId, dto, operator);
  }

  @Put(':id/alterar-senha')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Alterar senha de um usuário' })
  alterarSenha(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser() operator: any,
    @Body() dto: AlterarSenhaDto,
  ) {
    return this.usuariosService.alterarSenha(id, restauranteId, dto, operator);
  }

  @Post(':id/resetar-senha')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Resetar senha (gera temporária criptograficamente segura)' })
  resetarSenha(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser() operator: any,
  ) {
    return this.usuariosService.resetarSenha(id, restauranteId, operator);
  }

  @Delete(':id')
  @Roles('ADMIN' as any, 'SUPER_ADMIN' as any)
  @ApiOperation({ summary: 'Excluir usuário ou desativar quando houver histórico' })
  deletar(
    @Param('id', ParseIntPipe) id: number,
    @TenantId() restauranteId: number,
    @CurrentUser() operator: any,
  ) {
    return this.usuariosService.deletar(id, restauranteId, operator);
  }
}
