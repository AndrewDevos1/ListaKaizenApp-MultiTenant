import { BadRequestException } from '@nestjs/common';
import { normalizar } from '../catalogo-fornecedor/catalogo-parser';

export const MAX_LINHAS_FORNECEDORES = 1000;

export const CABECALHO_OBRIGATORIO = ['Nome', 'Contato', 'Meio de Envio'] as const;
export const COLUNAS_OPCIONAIS = ['Responsável', 'Observação'] as const;
export const CABECALHO_EXPORTACAO = [...CABECALHO_OBRIGATORIO, ...COLUNAS_OPCIONAIS];

export const normalizarNomeFornecedor = normalizar;

const csvErro = (linha: number, motivo: string) => new BadRequestException(`CSV malformado na linha ${linha}: ${motivo}`);

/**
 * Parser RFC 4180 estrito e puro (sem efeitos colaterais, sem trim, sem heurística de delimitador).
 * Separador de campo: vírgula. Fim de registro: CRLF (LF puro também é aceito). Quebras dentro de aspas
 * (CRLF/CR/LF) são normalizadas para LF. Rejeita: aspas em campo sem aspas, texto após aspas de
 * fechamento, aspas não fechadas, CR isolado fora de aspas, linha em branco e nº de colunas variável.
 * Um BOM UTF-8 inicial é descartado.
 */
export function parseCsvRfc4180(entrada: string): string[][] {
  const s = entrada.charCodeAt(0) === 0xfeff ? entrada.slice(1) : entrada;
  if (s.length === 0) throw new BadRequestException('Conteúdo vazio');
  const registros: string[][] = [];
  let campos: string[] = [];
  let valor = '';
  let linha = 1;
  let i = 0;
  const n = s.length;
  let emRegistro = false;
  const fimRegistro = () => {
    campos.push(valor);
    registros.push(campos);
    campos = [];
    valor = '';
    linha++;
    emRegistro = false;
  };
  while (i < n) {
    emRegistro = true;
    if (s[i] === '"') {
      // campo entre aspas
      i++;
      let fechou = false;
      while (i < n) {
        const c = s[i];
        if (c === '"') {
          if (s[i + 1] === '"') { valor += '"'; i += 2; continue; }
          fechou = true; i++; break;
        }
        if (c === '\r') { valor += '\n'; i += s[i + 1] === '\n' ? 2 : 1; linha++; continue; }
        if (c === '\n') { linha++; }
        valor += c; i++;
      }
      if (!fechou) throw csvErro(linha, 'aspas não fechadas');
      const prox = s[i];
      if (i < n && prox !== ',' && prox !== '\r' && prox !== '\n') throw csvErro(linha, 'texto após aspas de fechamento');
    } else {
      while (i < n && s[i] !== ',' && s[i] !== '\r' && s[i] !== '\n') {
        if (s[i] === '"') throw csvErro(linha, 'aspas em campo sem aspas');
        valor += s[i]; i++;
      }
    }
    if (i >= n) break; // último registro sem terminador
    if (s[i] === ',') {
      campos.push(valor); valor = ''; i++; // vírgula final deixa um campo vazio pendente (emRegistro)
    } else if (s[i] === '\r') {
      if (s[i + 1] !== '\n') throw csvErro(linha, 'CR isolado fora de aspas');
      i += 2; fimRegistro();
    } else {
      i++; fimRegistro();
    }
  }
  if (emRegistro) fimRegistro(); // arquivo sem terminador final
  const colunas = registros[0].length;
  registros.forEach((r, idx) => {
    if (r.length !== colunas) {
      const vazia = r.length === 1 && r[0] === '';
      throw new BadRequestException(
        `CSV malformado no registro ${idx + 1}: ${vazia ? 'linha em branco' : `esperadas ${colunas} colunas, encontradas ${r.length}`}`,
      );
    }
  });
  return registros;
}

export interface LinhaFornecedor {
  linha: number;
  valida: boolean;
  erros: string[];
  nome?: string;
  contato?: string;
  meioEnvio?: string;
  responsavel?: string;
  observacao?: string;
}

const LIMITES = { nome: 200, contato: 200, meioEnvio: 60, responsavel: 120, observacao: 1000 } as const;
const ROTULOS = { nome: 'nome', contato: 'contato', meioEnvio: 'meio de envio', responsavel: 'responsável', observacao: 'observação' } as const;

function validarCabecalho(cab: string[]): (keyof typeof LIMITES)[] {
  const c = cab.map((h) => h.normalize('NFC'));
  const obrig = CABECALHO_OBRIGATORIO as readonly string[];
  const esperadoBase = obrig.every((h, i) => c[i] === h) && c.length >= obrig.length;
  const resto = c.slice(obrig.length);
  const ordem = COLUNAS_OPCIONAIS as readonly string[];
  let pos = -1;
  const restoOk = resto.every((h) => {
    const idx = ordem.indexOf(h);
    if (idx <= pos) return false;
    pos = idx;
    return true;
  });
  if (!esperadoBase || !restoOk) {
    throw new BadRequestException(
      `Cabeçalho inválido. Esperado exatamente: ${CABECALHO_OBRIGATORIO.join(',')}[,Responsável][,Observação]`,
    );
  }
  const campos: (keyof typeof LIMITES)[] = ['nome', 'contato', 'meioEnvio'];
  for (const h of resto) campos.push(h === 'Responsável' ? 'responsavel' : 'observacao');
  return campos;
}

/** Parse + validação de TODAS as linhas; linhas inválidas são reportadas, não abortam o arquivo. */
export function parseFornecedoresCsv(conteudo: string): { linhas: LinhaFornecedor[] } {
  const registros = parseCsvRfc4180(conteudo);
  const campos = validarCabecalho(registros[0]);
  const dados = registros.slice(1);
  if (!dados.length) throw new BadRequestException('Arquivo sem linhas de dados');
  if (dados.length > MAX_LINHAS_FORNECEDORES) {
    throw new BadRequestException(`Excede o limite de ${MAX_LINHAS_FORNECEDORES} linhas`);
  }
  const linhas = dados.map((r, i): LinhaFornecedor => {
    const erros: string[] = [];
    const out: LinhaFornecedor = { linha: i + 2, valida: true, erros };
    campos.forEach((campo, idx) => {
      const v = (r[idx] ?? '').trim();
      if (campo !== 'observacao' && /[\r\n]/.test(v)) erros.push(`${ROTULOS[campo]} não pode conter quebra de linha`);
      if (v.length > LIMITES[campo]) erros.push(`${ROTULOS[campo]} excede ${LIMITES[campo]} caracteres`);
      if (v) out[campo] = v;
    });
    if (!out.nome && !erros.some((e) => e.startsWith('nome'))) erros.push('nome obrigatório');
    out.valida = erros.length === 0;
    return out;
  });
  return { linhas };
}

const escapar = (v: string) => {
  const seguro = /^[=+\-@]/.test(v) ? `'${v}` : v;
  const crlf = seguro.replace(/\r\n|\r|\n/g, '\r\n');
  return /[",\r\n]/.test(crlf) ? `"${crlf.replace(/"/g, '""')}"` : crlf;
};

/** Serializa em RFC 4180: separador CRLF, terminador CRLF, quebras embutidas normalizadas para CRLF. */
export function serializarCsv(registros: string[][]): string {
  return registros.map((r) => r.map(escapar).join(',') + '\r\n').join('');
}

export function serializarFornecedoresCsv(
  fornecedores: { nome: string; contato?: string | null; meioEnvio?: string | null; responsavel?: string | null; observacao?: string | null }[],
): string {
  return serializarCsv([
    [...CABECALHO_EXPORTACAO],
    ...fornecedores.map((f) => [f.nome, f.contato ?? '', f.meioEnvio ?? '', f.responsavel ?? '', f.observacao ?? '']),
  ]);
}
