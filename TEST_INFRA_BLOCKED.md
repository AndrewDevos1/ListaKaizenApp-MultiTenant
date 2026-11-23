# TEST_INFRA_BLOCKED

Visual browser/CFT acceptance unavailable: isolated Chrome cannot connect through the known WSL vsock path. No visual acceptance claimed.

Covered instead: behavioral UI-unit boundary in `apps/web/src/lib/atualizar-item-execucao-pop.test.ts`, invoked by `apps/web/src/app/collaborator/pops/page.tsx` before its `api.put`.
