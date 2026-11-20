# Plano de integração local — Compras/Fornecedores (#35, #37, #36, UI #37)

Candidata **local**; sem push/merge/Railway/produção. Branch `integration/compras-35-37-local`.

## Base
`origin/develop2` = `c27c6c2` (confirmado via `git fetch` + `rev-parse`). `develop` local (`0a2c0dc`) diverge e **não** é base. develop/develop2/main não alteradas. #33/#41 e EPI #48+ excluídos.

## Ordem e SHAs de origem (cherry-pick, parent antes de child)
| # | Origem | Commits aplicados |
|---|---|---|
| 1 | #35 `ba4e68a` | `dba33bb`, `95c6858`, `ff54075`, `ba4e68a` |
| 2 | #37 `3803dca` | `3803dca` |
| 3 | #36 `8bf8e6a` (contém #35) | só `1c3411b` (#35 já aplicado; `082f0a9`/`8bf8e6a` duplicam `ff54075`/`ba4e68a` e foram omitidos) |
| 4 | UI #37 `0588510` | `0588510` |
| 5 | Correção local | histórico em importação/confirmação (ver abaixo) |

Migrations (ordem lexicográfica, nenhuma editada): `20261117120000_catalogo_itens_fornecedor` < `20261117130000_almoxarifado_mvp` < `20261117135000_historico_precos`.

## Conflitos
Nenhum conflito textual (merges automáticos em `schema.prisma`, `app.module.ts`). `Sidebar.tsx` só vem de #37. Verificado manualmente: ambos os módulos presentes — `CatalogoFornecedorModule` e `AlmoxarifadoModule` em `AppModule`; modelos `CatalogoImportacao`, `HistoricoPrecoItem`, `AlmoxarifadoPosicao/Movimentacao` e relações inversas em `Restaurante`/`Item`/`Fornecedor`; item "Almoxarifado" na Sidebar.

## Achado corrigido: #36 não cobria importação
Antes: `atualizarPrecoItem` (ponto único) só era usado em `PUT`. `POST` (criar) e `confirmar` importação criavam `Item` com `precoAtual` **sem** evento de histórico, violando "histórico em TODA alteração de preço".
Correção: `criar(..., autor)` e `confirmar(fornecedorId, token, rid, autor)` grava `HistoricoPrecoItem` (anterior nulo, origem CATALOGO, autor do confirmador) na mesma transação do `item.create`. Importação só cria itens NOVO (nunca altera preço de existente; linhas REVISAO/IGNORAR não gravam) — logo não há outro caminho de alteração. Idempotência: confirmação repetida devolve resultado salvo, sem novo evento.
Testes: `criar` com preço inicial (unit + integração POST→PUT: nulo→4.25, 4.25→5). `catalogo-fornecedor.service.spec.ts` (RED confirmado antes da correção, depois verde), `catalogo-fornecedor.controller.spec.ts`, e integração real em `catalogo-fornecedor.integration.spec.ts` (1 evento por item importado, repetição não duplica).

## Gates reais (DB descartável `kzn_compras_test`, container `kzn-epi-visual-db`, 127.0.0.1:55500)
- Validador: host 127.0.0.1 e nome terminando `_test`; banco novo, não dropado.
- `prisma migrate deploy` do zero: 16 migrations OK. `prisma db seed` OK. `migrate diff --exit-code`: "No difference detected".
- Jest completo em `apps/api` (`--runInBand`, `DATABASE_URL`=`TEST_DATABASE_URL`): **29 suítes passed / 0 failed / 0 pending; 160 testes passed / 0 failed / 0 skipped / 0 todo**. Integração: catalogo 7, almoxarifado 13, historico-precos 8, ponto-noturno 1 — todas executadas.
- `tsc --noEmit` API: 0 erros. `tsc --noEmit` Web: 0 erros (após `npm --workspace=shared run build`).
- ESLint arquivos tocados: API 0 problemas; Web 0 erros, 4 warnings pré-existentes em `Sidebar.tsx`.
- Builds: API (`prisma generate && nest build`) OK; Web (`next build`) OK; shared OK.
- Não executado: aceite em navegador (UNVERIFIED).

## Riscos / questões abertas (decisão humana)
1. **Feature flag**: `CatalogoFornecedorController` usa `AuthGuard, RolesGuard, TenantGuard` **sem `ModuloGuard`**; `AlmoxarifadoController` usa `ModuloGuard` (`moduloAlmoxarifadoEpi`). Catálogo/histórico ficam acessíveis a ADMIN de qualquer tenant independente de flag. Não decidido aqui: definir se catálogo precisa de flag própria.
2. UI #37: Almoxarifado na Sidebar só com `moduloAlmoxarifadoEpi`; se desabilitado, a API nega e o item some (sem teste de UI desabilitada).
3. `criar` e `confirmar` mudaram de assinatura (novo param `autor`); único chamador é o controller.
4. Migration #36 cria trigger append-only; rollback abaixo.
5. Sem browser acceptance nem CI remoto.

## Rollback
- Código: `git revert` dos commits desta branch (ou descartar a branch/worktree local); develop2 intocada.
- Banco (se aplicado fora de descartável): migrations são aditivas. Reverter em ordem inversa: `DROP TABLE historico_precos_item` (+ trigger/função, enum `OrigemPreco`); `DROP TABLE almoxarifado_movimentacoes, almoxarifado_posicoes` (+ enum `TipoMovimentacaoAlmoxarifado`); `DROP TABLE catalogo_importacoes` (+ enum), `DROP INDEX`/colunas `codigo_fornecedor, marca, descricao, preco_atual` em `itens` (perde dados de catálogo/histórico/estoque — exportar antes). Depois remover linhas correspondentes de `_prisma_migrations`. Não editar migrations já aplicadas.
