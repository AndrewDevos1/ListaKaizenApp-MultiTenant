import { BadRequestException } from '@nestjs/common';
import {
  MAX_LINHAS_FORNECEDORES,
  parseCsvRfc4180,
  parseFornecedoresCsv,
  serializarCsv,
  serializarFornecedoresCsv,
} from './fornecedores-csv';

const H3 = 'Nome,Contato,Meio de Envio';
const H5 = 'Nome,Contato,Meio de Envio,Responsável,Observação';

describe('parseCsvRfc4180 (parser puro)', () => {
  it('lê registros CRLF e LF, com último registro sem quebra', () => {
    expect(parseCsvRfc4180('a,b\r\nc,d')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(parseCsvRfc4180('a,b\nc,d\n')).toEqual([['a', 'b'], ['c', 'd']]);
  });

  it('não faz trim: espaços fazem parte do campo', () => {
    expect(parseCsvRfc4180(' a , b ')).toEqual([[' a ', ' b ']]);
  });

  it('campos vazios e aspas duplas escapadas', () => {
    expect(parseCsvRfc4180('a,,"x ""y"" z",')).toEqual([['a', '', 'x "y" z', '']]);
  });

  it('vírgula e quebras de linha dentro de campo entre aspas', () => {
    expect(parseCsvRfc4180('"a,b","l1\r\nl2\nl3\rl4"\r\n')).toEqual([['a,b', 'l1\nl2\nl3\nl4']]);
  });

  it('remove BOM inicial', () => {
    expect(parseCsvRfc4180('﻿a,b')).toEqual([['a', 'b']]);
  });

  it.each([
    ['aspa em campo sem aspas', 'a,b"c\r\n'],
    ['texto após aspas de fechamento', '"a"x,b\r\n'],
    ['aspas não fechadas', 'a,"b\r\nc'],
    ['CR isolado fora de aspas', 'a,b\rc,d'],
    ['número de colunas diferente', 'a,b\r\nc\r\n'],
    ['linha em branco no meio', 'a,b\r\n\r\nc,d\r\n'],
    ['conteúdo vazio', ''],
  ])('detecta CSV malformado: %s', (_n, csv) => {
    expect(() => parseCsvRfc4180(csv)).toThrow(BadRequestException);
  });

  it('mensagem de erro informa a linha', () => {
    expect(() => parseCsvRfc4180('a,b\r\nc,d"e\r\n')).toThrow(/linha 2/);
  });
});

describe('parseFornecedoresCsv', () => {
  it('aceita cabeçalho obrigatório de 3 colunas', () => {
    const { linhas } = parseFornecedoresCsv(`${H3}\r\nAcme,11 9999,WhatsApp\r\n`);
    expect(linhas).toEqual([
      expect.objectContaining({ linha: 2, valida: true, nome: 'Acme', contato: '11 9999', meioEnvio: 'WhatsApp', erros: [] }),
    ]);
  });

  it('aceita Responsável e Observação opcionais (na ordem)', () => {
    const { linhas } = parseFornecedoresCsv(`${H5}\r\nAcme,c,m,Maria,"l1\r\nl2"\r\n`);
    expect(linhas[0]).toMatchObject({ responsavel: 'Maria', observacao: 'l1\nl2', valida: true });
    const so4 = parseFornecedoresCsv('Nome,Contato,Meio de Envio,Responsável\r\nAcme,c,m,Maria').linhas;
    expect(so4[0]).toMatchObject({ responsavel: 'Maria' });
    expect(so4[0].observacao).toBeUndefined();
  });

  it.each([
    ['caixa diferente', 'nome,Contato,Meio de Envio'],
    ['sem acento', 'Nome,Contato,Meio de Envio,Responsavel'],
    ['faltando coluna', 'Nome,Contato'],
    ['ordem trocada', 'Contato,Nome,Meio de Envio'],
    ['espaço extra', 'Nome, Contato,Meio de Envio'],
    ['coluna desconhecida', 'Nome,Contato,Meio de Envio,CNPJ'],
    ['Observação sem Responsável fora de ordem', 'Nome,Contato,Meio de Envio,Observação,Responsável'],
  ])('rejeita cabeçalho inexato: %s', (_n, h) => {
    expect(() => parseFornecedoresCsv(`${h}\r\nA,b,c`)).toThrow(BadRequestException);
  });

  it('sem linhas de dados => erro', () => {
    expect(() => parseFornecedoresCsv(`${H3}\r\n`)).toThrow(BadRequestException);
  });

  it('valida cada linha sem abortar o arquivo (nome obrigatório, tamanhos, quebra no nome)', () => {
    const { linhas } = parseFornecedoresCsv(
      [H3, ',c,m', `${'x'.repeat(201)},c,m`, '"a\nb",c,m', 'Ok,c,m'].join('\r\n'),
    );
    expect(linhas.map((l) => l.valida)).toEqual([false, false, false, true]);
    expect(linhas[0].erros).toContain('nome obrigatório');
    expect(linhas[1].erros).toContain('nome excede 200 caracteres');
    expect(linhas[2].erros).toContain('nome não pode conter quebra de linha');
  });

  it('aparar valores e vazio vira undefined', () => {
    const { linhas } = parseFornecedoresCsv(`${H3}\r\n  Acme  ,  ,m\r\n`);
    expect(linhas[0]).toMatchObject({ nome: 'Acme', meioEnvio: 'm' });
    expect(linhas[0].contato).toBeUndefined();
  });

  it('limite de linhas', () => {
    const corpo = Array.from({ length: MAX_LINHAS_FORNECEDORES + 1 }, (_, i) => `F${i},c,m`).join('\r\n');
    expect(() => parseFornecedoresCsv(`${H3}\r\n${corpo}`)).toThrow(/limite/);
  });

  it('propaga CSV malformado em qualquer ponto do arquivo (arquivo inteiro validado)', () => {
    expect(() => parseFornecedoresCsv(`${H3}\r\nA,b,c\r\nB,"c,d\r\n`)).toThrow(BadRequestException);
  });
});

describe('serializarCsv / serializarFornecedoresCsv', () => {
  it('usa CRLF, termina com CRLF e escapa aspas, vírgulas e quebras', () => {
    expect(serializarCsv([['a', 'b,c'], ['x"y', 'l1\nl2']])).toBe('a,"b,c"\r\n"x""y","l1\r\nl2"\r\n');
  });

  it('normaliza CR, LF e CRLF embutidos para CRLF', () => {
    expect(serializarCsv([['a\rb\nc\r\nd']])).toBe('"a\r\nb\r\nc\r\nd"\r\n');
  });

  it('neutraliza fórmulas de planilha', () => {
    expect(serializarCsv([['=1+1', '+x', '-x', '@x']])).toBe("'=1+1,'+x,'-x,'@x\r\n");
  });

  it('exporta cabeçalho completo e ida-e-volta é reimportável', () => {
    const csv = serializarFornecedoresCsv([
      { nome: 'Acme, Ltda', contato: null, meioEnvio: 'Email', responsavel: 'Zé', observacao: 'a\nb' },
    ]);
    expect(csv.startsWith(`${H5}\r\n`)).toBe(true);
    const { linhas } = parseFornecedoresCsv(csv);
    expect(linhas[0]).toMatchObject({ nome: 'Acme, Ltda', meioEnvio: 'Email', responsavel: 'Zé', observacao: 'a\nb' });
    expect(linhas[0].contato).toBeUndefined();
  });
});
