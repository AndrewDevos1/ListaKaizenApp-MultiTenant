import assert from 'node:assert/strict';
import { consultarEspelhoRh } from './espelho-rh';

async function main() {
  const chamadas: string[] = [];
  const resultado = await consultarEspelhoRh(async (url) => {
    chamadas.push(url);
    return { data: url.includes('/resumo') ? { colaboradores: [{ usuarioId: 7, nome: 'Ana', pendente: false, minutosRealizados: 480, minutosPrevistos: 480, saldoOperacionalMinutos: 0, diasPendentes: 0 }] } : { totais: { minutosRealizados: 480, minutosPrevistos: 480, saldoOperacionalMinutos: 0, diasPendentes: 0 } } };
  }, '2026-11', 7);
  assert.deepEqual(chamadas, [
    '/v1/admin/espelho-ponto?competencia=2026-11&usuarioId=7',
    '/v1/admin/espelho-ponto/resumo?competencia=2026-11',
  ]);
  assert.equal(resultado.erro, undefined);
  assert.equal(resultado.espelho?.totais.minutosRealizados, 480);
  assert.equal(resultado.resumo[0].nome, 'Ana');

  const falha = await consultarEspelhoRh(async () => { throw new Error('offline'); }, '2026-11');
  assert.equal(falha.erro, 'Não foi possível consultar o espelho do período.');
}

void main();
