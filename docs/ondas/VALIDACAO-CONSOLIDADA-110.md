# Validação consolidada local #110

- Data: 2026-11-22
- Candidata: `f8d9131dd5327f0a73c45855205b5f74098f42ef` (`integration/wave3-epi-reduced-local`)
- Escopo: somente local, PostgreSQL sintético descartável. Nenhum runtime, browser, produção, Railway ou banco real foi acionado.
- Resultado final: **GO técnico local**. Gates de banco/API e Web passaram; browser/runtime permanecem fora do escopo.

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

## Revalidação de isolamento (SHA `366f290c5d907349faba60afa281b6503ceaa780`)

Esta rodada não altera código, lockfile, migration ou manifesto. Ela corrige somente o artefato de validação #110: `node_modules` era symlink para `/home/devos/.hermes/cache/scratch/wave110/verified-source/node_modules`.

- Confirmado por `lstat`/`readlink`; symlink removido sem `git clean`.
- `npm ci --ignore-scripts` concluído no próprio worktree; `node_modules` é diretório, não symlink.
- `require.resolve('react')` e `require.resolve('shared')`, a partir de `apps/web`, resolvem sob este worktree; `shared` resolve para `packages/shared/dist/index.js` local.
- Diagnóstico prévio: `apps/web/package.json` declara `shared: "*"`; `packages/shared/package.json` expõe `dist`; `tsconfig` não contém alias para `shared`. Logo, a falha original era layout de dependência, não defeito de configuração do SHA.
- `npm --workspace=shared run build`: PASS.
- Web `tsc --noEmit`: PASS.
- Web `eslint src --max-warnings=0`: FAIL, 0 errors e 113 warnings preexistentes; portanto não atende o gate estrito de 0 warnings.
- `NEXT_PUBLIC_API_URL=http://127.0.0.1:9 npm run build --workspace=web`: PASS. O erro original `Can't resolve 'shared'` não ocorreu.
- API Jest/DB não reexecutados: instalação foi congelada e sem scripts; nenhuma fonte, lockfile, Prisma schema/client ou migration foi alterado. O gate anterior permanece a evidência de API/DB.

## Revalidação Web: lint estrito

- Base de código preservada: `f8d9131dd5327f0a73c45855205b5f74098f42ef`.
- As 113 ocorrências foram reduzidas previamente; a rodada final classificou e corrigiu as 8 restantes: 1 import não usado, 1 dependência de hook, 6 `<img>`.
- Avatares agora usam `next/image` com `width`, `height` e `alt`; URLs de avatar dinâmicas usam `unoptimized` para preservar suporte a `data:` e origens de API sem degradar o layout.
- `npm run lint -- --max-warnings=0` em `apps/web`: PASS, 0 errors, 0 warnings.
- `npm run build` em `apps/web`: PASS; compilação, typecheck e geração de 29 páginas concluídos.
- `npm run build` em `apps/api`: PASS (`prisma generate && nest build`).

## Pendências operacionais

Browser autenticado, runtime e qualquer ato externo permanecem fora deste escopo. Produção continua não autorizada.

## Decisão

**GO técnico local para Web lint/build e API build.** Evidência anterior de DB/API Jest, migrations e rollback permanece registrada acima; estes gates não foram reexecutados nesta rodada Web.
