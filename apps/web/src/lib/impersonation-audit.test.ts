import assert from 'node:assert/strict';
import test from 'node:test';
import { auditActors } from './impersonation-audit';

test('START/END distinguish operator from target without rewriting persisted authorship', () => {
  for (const acao of ['IMPERSONATION_STARTED', 'IMPERSONATION_ENDED']) {
    assert.deepEqual(auditActors({ acao, usuarioId: 1, usuarioNome: 'Operador', operatorId: null, impersonationSessionId: null, entidadeId: 9, detalhes: { targetUserId: 2 } }), { effective: 2, operator: 'Operador', session: 9 });
  }
});
test('mutations preserve effective actor; normal actions have no operator/session', () => {
  assert.deepEqual(auditActors({ acao: 'UPDATE', usuarioId: 2, usuarioNome: 'Alvo', operatorId: 1, operatorNome: 'Operador', impersonationSessionId: 9 }), { effective: 'Alvo', operator: 'Operador', session: 9 });
  assert.deepEqual(auditActors({ acao: 'UPDATE', usuarioId: 2, usuarioNome: 'Alvo' }), { effective: 'Alvo', operator: 'Ação própria', session: '-' });
});
