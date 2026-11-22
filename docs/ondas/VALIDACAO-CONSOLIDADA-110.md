# Validação consolidada local #110

- Data: 2026-11-22
- Candidata: `f8d9131dd5327f0a73c45855205b5f74098f42ef` (`integration/wave3-epi-reduced-local`)
- Escopo: somente local, PostgreSQL sintético descartável. Nenhum runtime, browser, produção, Railway ou banco real foi acionado.
- Resultado: **NO-GO LOCAL**. Gates de banco/API passaram; build Web falhou.

## Ambiente e isolamento

- Container novo, efêmero, labels `owner=kaizen-wave110`, `hermes.disposable=true`, porta somente `127.0.0.1` (identificadores sanitizados).
- DB principal: `wave110_test`; banco de restauração: `wave110_restore_test`; ambos terminam em `_test`.
- Senha aleatória, não registrada neste documento.
- `npm ci --ignore-scripts` executado em cópia imutável do SHA para evitar alteração de código/lockfile da candidata.

## Gates executados

| Gate | Resultado | Evidência sanitizada |
|---|---|---|
| SHA e worktree | PASS | HEAD confirmado `f8d9131dd5327f0a73c45855205b5f74098f42ef`; antes do dossiê, sem diff rastreado. |
| Fresh `prisma migrate deploy` | PASS | 30 migrations aplicadas em DB novo. |
| Seed | PASS | seed sintético concluído. |
| `prisma migrate diff --exit-code` | PASS | `No difference detected.` |
| API Jest completo | PASS | `REQUIRE_DB_INTEGRATION=1`; 40 suites, 267 testes, 0 skip, 0 falhas. |
| API lint | PASS | `eslint "{src,test}/**/*.ts" --max-warnings 0`, saída 0. |
| API build/tsc | PASS | `prisma generate && nest build`, saída 0. |
| Web lint | PASS com baseline | saída 0; 113 warnings preexistentes, 0 errors. |
| Web build | **FAIL** | `NEXT_PUBLIC_API_URL=http://127.0.0.1:3999 npm run build --workspace=apps/web`: `Module not found: Can't resolve 'shared'` em `src/components/Sidebar.tsx`. |
| Upgrade pré-onda | PASS | base sintética pré-201200, aplicada migration final; snapshot R$120 preservado em entrega/custódia/termo após catálogo R$150. |
| Legado inválido | PASS | termo assinado com snapshot zero interrompeu migration 201200 com erro explícito. |
| Constraint | PASS | INSERT SQL direto com `valor_referencia=0` rejeitado pela constraint positiva. |
| Rollback ensaiado | PASS | downs 201200 e 201300 executados somente em cópias descartáveis; invariantes SQL confirmadas. |
| Backup/restore | PASS | `pg_dump -Fc`, restore em outro `_test`; contagens iguais, schema normalizado igual. |

## Migração, upgrade e rollback

O gate executável `apps/api/scripts/test-snapshot-legacy-migration.sh` passou no SHA candidato. Ele comprovou deploy fresh e sem drift, upgrade real de banco pré-onda, preservação de R$120 contra mudança de catálogo para R$150, bloqueio de termo assinado com snapshot inválido, CHECK de valor positivo e os dois downs versionados.

Não houve edição de migrations nem de `_prisma_migrations`. Rollback foi somente ensaio em cópias sintéticas; migrations Prisma permanecem forward-only operacionalmente.

## Backup/restore

- Formato: `pg_dump -Fc` de dados exclusivamente sintéticos.
- SHA-256 do dump: `d8cf4766efc9a932420b5c1525ac4fc5a0f1d5ed311727db04e4d86f4edbfb84`.
- Contagens original/restaurada: `forn=8,hist=6,m=30,mat=43,pos=43,r=17,sub=11,u=29`.
- SHA-256 do schema normalizado original/restaurado: `9859d0bbba2538fa8c25bceb94d9bdbd7c39f45caf84d6469cc2c289abd2698d`.
- Normalização removeu somente tokens aleatórios `\\restrict`/`\\unrestrict` inseridos pelo `pg_dump`; diff estrutural vazio.

## Verificações de domínio

- Flags tenant seed: restaurante 1 `catalogo=true`, `epi=true`; restaurante 2 `catalogo=false`, `epi=true`.
- Catálogo/histórico: 8 fornecedores; 6 registros em `historico_precos_item`.
- EPI: 43 materiais com valor positivo; 43 posições; 30 snapshots não nulos no DB final de validação.
- #45 coberto no Jest completo: `submissoes.concorrencia.integration.spec.ts` passou.
- Fluxos EPI, PDF e snapshot cobertos pelas suites de integração/serviço e pelo gate SQL de upgrade acima.

## Impedimentos para promoção

1. **Bloqueador técnico local:** Web build não resolve o pacote `shared`; corrigir/configurar o workspace e repetir build no SHA alterado.
2. Browser e runtime deliberadamente não executados neste escopo; permanecem pendentes de agente responsável.
3. Produção não autorizada: requer alvo explícito, backup jurídico/restaurável, retenção definida, CI do SHA final e aceite humano/browser.
4. Lint Web tem 113 warnings baseline; não bloqueou por erro, mas requer saneamento/política antes de gate estrito `--max-warnings 0`.

## Decisão

**NO-GO LOCAL #110**, exclusivamente pelo build Web falho. API, migration fresh/upgrade/rollback e backup/restore estão aprovados localmente. Revalidar todos os gates afetados após a correção do workspace Web.
