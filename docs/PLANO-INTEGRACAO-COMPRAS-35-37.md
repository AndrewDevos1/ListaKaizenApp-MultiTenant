# Plano de integração local — Compras/Fornecedores (#35, #36, #37)

Candidata local Onda 2; sem push, merge, Railway, produção ou banco real. Base: `da63f17`.

## Ordem

Migrations lexicográficas, nenhuma editada:

`20261117120000_catalogo_itens_fornecedor` < `20261117135000_historico_precos` < `20261118200000_modulo_catalogo_fornecedor`.

Almoxarifado está excluído desta onda: sem migration, controlador, guard, UI ou flag desse módulo.

## Escopo

- Catálogo por fornecedor: CRUD, preview/importação idempotente e páginas admin.
- Histórico append-only: criação, atualização e confirmação de importação.
- `moduloCatalogoFornecedor`: migration, seed, DTO, serviço, guard, payload e toggle SUPER_ADMIN.
- `SuperAdminTenantGuard`: dependência estrutural somente do provider/controller de catálogo para resolver o tenant selecionado; não introduz almoxarifado.

## Rollback

Código: descartar/reverter a candidata local. Banco: downs versionados em `docs/rollback/compras-35-37/`, ordem inversa `18200000`, `17135000`, `17120000`, em transação e somente DB descartável. Nunca editar migration aplicada ou `_prisma_migrations`.
