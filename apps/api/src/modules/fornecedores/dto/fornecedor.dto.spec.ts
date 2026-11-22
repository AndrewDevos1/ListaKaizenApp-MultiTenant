import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateFornecedorDto } from './create-fornecedor.dto';
import { UpdateFornecedorDto } from './update-fornecedor.dto';
import { ConfirmarImportacaoFornecedoresDto, PreviewImportacaoFornecedoresDto } from './importacao-fornecedores.dto';

const erros = async (cls: any, obj: object) =>
  (await validate(plainToInstance(cls, obj), { whitelist: true, forbidNonWhitelisted: true })).map((e) => e.property);

describe('CreateFornecedorDto', () => {
  it('aceita campos novos e listaIds', async () => {
    expect(await erros(CreateFornecedorDto, {
      nome: 'Acme', contato: 'c', meioEnvio: 'WhatsApp', responsavel: 'Maria', observacao: 'obs', listaIds: [1, 2],
    })).toEqual([]);
  });

  it('exige nome não vazio e aplica trim', async () => {
    expect(await erros(CreateFornecedorDto, { nome: '   ' })).toContain('nome');
    expect(plainToInstance(CreateFornecedorDto, { nome: '  Acme ' }).nome).toBe('Acme');
  });

  it('limites de tamanho', async () => {
    expect(await erros(CreateFornecedorDto, { nome: 'x'.repeat(201) })).toContain('nome');
    expect(await erros(CreateFornecedorDto, { nome: 'a', observacao: 'x'.repeat(1001) })).toContain('observacao');
    expect(await erros(CreateFornecedorDto, { nome: 'a', meioEnvio: 'x'.repeat(61) })).toContain('meioEnvio');
  });

  it('listaIds: inteiros positivos, sem repetição, máx. 200', async () => {
    expect(await erros(CreateFornecedorDto, { nome: 'a', listaIds: ['x'] })).toContain('listaIds');
    expect(await erros(CreateFornecedorDto, { nome: 'a', listaIds: [0] })).toContain('listaIds');
    expect(await erros(CreateFornecedorDto, { nome: 'a', listaIds: [1, 1] })).toContain('listaIds');
    expect(await erros(CreateFornecedorDto, { nome: 'a', listaIds: Array.from({ length: 201 }, (_, i) => i + 1) })).toContain('listaIds');
  });

  it('rejeita propriedades desconhecidas (restauranteId, nomeNormalizado)', async () => {
    expect(await erros(CreateFornecedorDto, { nome: 'a', restauranteId: 2 })).toContain('restauranteId');
    expect(await erros(CreateFornecedorDto, { nome: 'a', nomeNormalizado: 'a' })).toContain('nomeNormalizado');
  });
});

describe('UpdateFornecedorDto', () => {
  it('tudo opcional; null/"" permitido para limpar campos de texto e e-mail', async () => {
    expect(await erros(UpdateFornecedorDto, {})).toEqual([]);
    expect(await erros(UpdateFornecedorDto, { contato: null, email: '', cnpj: null, observacao: '' })).toEqual([]);
  });

  it('nome, quando enviado, não pode ser vazio; ativo booleano; listaIds [] permitido', async () => {
    expect(await erros(UpdateFornecedorDto, { nome: '' })).toContain('nome');
    expect(await erros(UpdateFornecedorDto, { ativo: 'sim' })).toContain('ativo');
    expect(await erros(UpdateFornecedorDto, { listaIds: [] })).toEqual([]);
  });

  it('e-mail inválido continua rejeitado', async () => {
    expect(await erros(UpdateFornecedorDto, { email: 'x' })).toContain('email');
  });
});

describe('DTOs de importação', () => {
  it('preview exige conteúdo string não vazio e limita 2 MB; não aceita formato', async () => {
    expect(await erros(PreviewImportacaoFornecedoresDto, { conteudo: 'a' })).toEqual([]);
    expect(await erros(PreviewImportacaoFornecedoresDto, {})).toContain('conteudo');
    expect(await erros(PreviewImportacaoFornecedoresDto, { conteudo: 'x'.repeat(2_000_001) })).toContain('conteudo');
    expect(await erros(PreviewImportacaoFornecedoresDto, { conteudo: 'a', formato: 'texto' })).toContain('formato');
  });

  it('confirmar exige token UUID', async () => {
    expect(await erros(ConfirmarImportacaoFornecedoresDto, { token: 'abc' })).toContain('token');
    expect(await erros(ConfirmarImportacaoFornecedoresDto, { token: '3f2b8f0e-1c4d-4a5b-9c6d-7e8f9a0b1c2d' })).toEqual([]);
  });
});
