# Ciclo 1 — recuperação funcional do legado (local)

- Base funcional: `b250b6e5a52df1f78b3fdd9311342667523b6d6f`.
- Acumuladora local: `integration/legado-core-local`.
- SHA cumulativo: `041d869bc209751bc5bfd4382b2346796808c76e`.
- Escopo concluído: #71, #72, #75 e #81. Não foram iniciadas #73, #82 ou outras issues.
- Ações remotas, produção, Railway, banco real, deploy, push, PR e merge remoto: não executados.

## Entregas

| Ticket | Entrega | Commits locais principais |
|---|---|---|
| #71 | Copiar/mover itens preservando saldo, mínimo, threshold, fardo e tenant; locks e transações contra duplicação/perda concorrente. | `47c9550`, `8a560f0`, `6670160` |
| #72 | CSV legado/moderno RFC4180, add/replace atômico, criação de lista por CSV, locks de replace e UI. | `d1f56f0`, `fa5f3f0`, `3a134af`, `06987bc` |
| #75 | Cancelamento auditável de submissão pendente, reenvio, lote, RBAC/tenant, concorrência e UI. | `19bcaed`, `c2d65ab`, `d3d9c59`, `8264ed1` |
| #81 | Recebimento idempotente com saldo persistido, estorno seguro, auditoria imutável, UI e serialização com move. | `ced5fc5`, `ba9cd4e`, `bdc6e99` |

## Gates cumulativos

- PostgreSQL descartável `kaizen-cycle1-cumulative-041d869`: criado e removido.
- Fresh `prisma migrate deploy`, seed e `prisma migrate diff --exit-code`: PASS.
- API Jest com integração DB: 3 execuções, 44 suítes e 303 testes por execução: PASS.
- E2E API: 2 suítes, 20 testes: PASS.
- API lint/build: PASS.
- Shared build: PASS.
- Web lint estrito, tsc e build com API loopback: PASS.
- `git diff --check`: PASS.
- Revisões independentes #71, #72, #75, #81 e do corretor cross-onda: APPROVE após correções.
- Browser autenticado: BLOCKED; não houve credenciais/vault/harness elegíveis. Não foi inferido como PASS.
- Gate de snapshot #110: não executado neste ciclo; bloqueio prévio permanece fora do escopo.

## Situação

**GO técnico local do Ciclo 1.** Não é autorização de produção ou promoção remota.

Pendências externas: browser autenticado, qualquer validação de ambiente remoto e todos os atos remotos permanecem fora deste ciclo.

## Artefatos temporários

Os diretórios das tarefas são clones locais criados como fallback porque `git worktree add` falhou em Git 2.43 com `builtin/worktree.c:449`. Não são worktrees registradas, portanto `git worktree remove` não é aplicável. Foram preservados; nenhuma remoção recursiva foi executada.
