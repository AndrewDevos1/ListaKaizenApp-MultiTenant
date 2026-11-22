# Ciclo 2 — recuperação funcional local

- Base do ciclo: `36b343f`.
- Acumuladora: `integration/legado-core-local`.
- Escopo concluído: #80, #88 e #114. Nenhum outro ticket foi iniciado.
- Operações remotas, Railway, produção, banco real, push, PR, merge remoto, deploy e cutover: não executados.

## Entregas

| Ticket | Entrega | Commits principais |
|---|---|---|
| #80 | Mesclagem de submissões aprovadas por `itemId`, fontes e snapshot auditável; idempotência por payload; UI sem alegar entrega WhatsApp. | `d14a5d9`, `d21bb20`, `a1b46a6` |
| #88 | Cadastro fornecedor, associações com listas, CSV RFC4180 com prévia/confirmação, exportação, RBAC e tenant. | `ab1d2be` |
| #114 | Cotação por déficit `max(mínimo-atual, 0)` em `ListaItemRef` por fornecedor; preço isolado em `CotacaoItem`. | `5596089`, `c22e2ce`, `b78c6ee`, `cc71980` |

## Gates

- Fresh `prisma migrate deploy`, seed e `prisma migrate diff --exit-code`: PASS.
- API Jest com DB: 3 execuções, 53 suítes e 405 testes por execução: PASS.
- E2E focados: #80 2/2; #88 18/18; #114 concorrência 1/1; Ciclo 1 listas 12/12, submissões 8/8, recebimento 11/11: PASS.
- API lint/build e shared build: PASS.
- Web lint estrito, tsc e build loopback: PASS.
- Flake EADDRINUSE: reproduzida antes da correção em 3 de 5 grupos; corrigida com listener único explícito nas três suites; grupo repetido 5x 34/34 e API Jest 3x verde.
- Revisões independentes de cada ticket e dos corretores: APPROVE após correções.

## Limitações

- Browser autenticado: BLOCKED. Não há evidência de aceitação visual autenticada, e builds/E2E não a substituem.
- Gate de snapshot #110: não executado; fora do escopo dos ciclos locais.
- `git diff --check` aponta CRLF legado/imóvel na migration publicada `20261122180000_fornecedores_cadastro_importacao`; não foi reformatada para preservar migration publicada.

## Limpeza

Clones locais exclusivos, comprovadamente integrados/limpos/sem processos, removidos por allow-list:

- `cycle2-issue80-merge-submissoes`: ~1,392,325 KB.
- `cycle2-issue88-fornecedores`: ~1,382,066 KB.
- `cycle2-issue114-cotacoes`: ~1,375,955 KB.

As branches temporárias correspondentes foram removidas após comprovação de ancestry. Nenhuma worktree preexistente foi removida.

## Decisão

**GO técnico local.** Não constitui autorização de promoção remota, produção ou cutover.
