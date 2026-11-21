# Arquitetura de módulos multi-tenant

Base: `origin/develop2` (c27c6c2). Marcação **[candidata]** = presente nas candidatas locais EPI/compras (worktrees `integration-epi-consolidated`, `issue-44-superadmin-modulo`, `compras-flag-catalogo`), ainda não em develop2. Regras normativas: seção "Module Governance (Multi-Tenant)" do `AGENTS.md`.

## 1. Modelo de dados da flag
- Uma coluna booleana por módulo em `Restaurante` (`apps/api/prisma/schema.prisma`): `moduloPonto` (default `false`), `moduloFuncionarios` (default `true`), `moduloAlmoxarifadoEpi` (default `true`), mapeadas `modulo_*` snake_case.
- Migration de origem: `apps/api/prisma/migrations/20261018000000_add_restaurante_modules/migration.sql`.
- Tipo do módulo: `RestauranteModulo` em `apps/api/src/common/decorators/modulo.decorator.ts` (união de strings; novo módulo = novo literal).
- **[candidata]** `moduloCatalogoFornecedor` (`@default(false)`), migration `20261118200000_modulo_catalogo_fornecedor` (worktree `compras-flag-catalogo`).

## 2. Guards e ordem
Padrão de controller em develop2 (ex.: `apps/api/src/modules/ponto/ponto.controller.ts`, `usuarios.controller.ts`):
```ts
@Modulo('moduloPonto')
@UseGuards(AuthGuard('jwt'), RolesGuard, TenantGuard, ModuloGuard)
```
Ordem obrigatória: autenticação → papel (`common/guards/roles.guard.ts`) → tenant (`tenant.guard.ts`) → [`SuperAdminTenantGuard`] → módulo (`modulo.guard.ts`). `ModuloGuard` lê a flag via `RestauranteModulosService.findEnabled` (`apps/api/src/modules/restaurantes/restaurante-modulos.service.ts`); sem `@Modulo` é no-op; flag desligada → 403 "Módulo não habilitado para este restaurante".

Estado em develop2: `ModuloGuard` retorna `true` para SUPER_ADMIN incondicionalmente (bypass). `SuperAdminTenantGuard` **não existe** em develop2.

**[candidata]** (`issue-44-superadmin-modulo`, `compras-flag-catalogo`):
- `apps/api/src/modules/almoxarifado/super-admin-tenant.guard.ts`: SUPER_ADMIN sem `restauranteId` na query → 400 "SUPER_ADMIN deve informar restauranteId". Posição: `RolesGuard, TenantGuard, SuperAdminTenantGuard, ModuloGuard` (ver `almoxarifado.controller.ts`).
- `ModuloGuard` com SUPER_ADMIN: se enviar `restauranteId`, a flag daquele restaurante é checada (`['CONTADOR','SUPER_ADMIN']` usam `query.restauranteId`); sem seleção, passa nas rotas sem `SuperAdminTenantGuard` (preserva #44).
- Regra alvo (AGENTS.md #3): rota de módulo sem `restauranteId` para SUPER_ADMIN deve falhar; o guard hoje vive dentro de `modules/almoxarifado`, deve ser promovido a `common/guards` ao ser generalizado.

CONTADOR: `TenantGuard` valida vínculo `contadorRestaurante` para o `restauranteId` da query; `ModuloGuard` usa o mesmo id.

## 3. Claims de auth
- `apps/api/src/modules/auth/auth.service.ts` devolve `modulos` (`moduloPonto`, `moduloFuncionarios`, `moduloAlmoxarifadoEpi`) no login/refresh/`me` a partir do restaurante do usuário; usuário sem restaurante → `modulos` nulo.
- Claims são só para UI. Autorização sempre consulta o banco no `ModuloGuard` (flag desligada vale na hora, sem esperar expiração do token).
- Novo módulo: adicionar a flag nos dois `select`/mapeamentos de `auth.service.ts`, em `RestauranteModulosService.findEnabled` e no tipo de `apps/web/src/contexts/AuthContext.tsx`.

## 4. UI / menu
- `apps/web/src/components/Sidebar.tsx`: itens por `user?.modulos?.<flag>`; em develop2 `isSuperAdmin ||` mostra tudo para SUPER_ADMIN (`funcionariosEnabled`, `pontoEnabled`). Regra alvo: SUPER_ADMIN segue a flag do restaurante selecionado. **[candidata]** `compras-flag-catalogo` ("respeitar flag do catálogo para super admin").
- Toggle administrativo: `apps/web/src/app/admin/restaurantes/page.tsx` → `PUT /restaurantes/:id/modulos` (`restaurantes.controller.ts`, DTO `dto/update-restaurante-modulos.dto.ts`, `restaurantes.service.ts#updateModulos`). Restrito a SUPER_ADMIN.
- UI esconde; backend bloqueia (AGENTS.md #4). UI nunca é a única barreira.

## 5. Seed
`apps/api/prisma/seed.ts` cria "Restaurante Demo" via `upsert`; não define flags (vale o default do schema). Seed novo não deve ligar módulo desligado por padrão em dado compartilhado; ligar só em seed de teste/demo, explicitamente.

## 6. Migration forward-only + down SQL
- Migration de flag: `ALTER TABLE "restaurantes" ADD COLUMN "modulo_x" BOOLEAN NOT NULL DEFAULT false;` (aditiva, idempotência não necessária).
- **Nunca** editar migration já aplicada; correção = nova migration.
- Down SQL versionado **fora** de `apps/api/prisma/migrations/` (o Prisma trata toda pasta ali como migration). Local sugerido: `docs/rollback/<timestamp>_<nome>.down.sql` (convenção nova; ainda não existe — hoje há só rollback em texto: `docs/issue-6-atestados-rollback.md`).
- Rollback: parar tráfego do módulo → backup → executar down SQL → `prisma migrate resolve --rolled-back <migration>`. Não executar em banco compartilhado sem backup.
- Validação: `scripts/validate-migrations-isolated.sh` (container PostgreSQL descartável; `migrate deploy` do zero) + `prisma migrate diff` = 0 contra o schema.

## 7. Desativação sem exclusão
Desligar flag = 403 nas rotas; tabelas e linhas do módulo ficam intactas e reaparecem ao religar. `DELETE /restaurantes/:id` é soft (`ativo: false`). Proibido: `onDelete: Cascade` disparado por toggle, job de limpeza, ou zerar dados ao desativar.

## 8. Auditoria de configuração
- Modelo disponível: `AppLog` (`schema.prisma`: `restauranteId`, `usuarioId`, `acao`, `entidade`, `entidadeId`, `detalhes Json`, `criadoEm`).
- **Lacuna em develop2**: `RestaurantesService.updateModulos` faz `update` direto sem registrar auditoria. Obrigação (AGENTS.md #6): gravar em `AppLog` (`acao: 'MODULO_ALTERADO'`, `entidade: 'Restaurante'`, `detalhes: { modulo, de, para }`, `usuarioId` do SUPER_ADMIN) na mesma transação do update. Não corrigir em massa; fazer no PR do primeiro módulo migrado.

## 9. Matriz de testes mínima (por módulo)
| Caso | Esperado |
|---|---|
| Tenant A flag on, usuário A | 200 |
| Tenant A flag off, usuário A | 403 |
| Usuário A acessa dado do tenant B (flag on em ambos) | 403/404, nada vaza |
| Tenant A on / tenant B off | A 200, B 403 |
| SUPER_ADMIN + `restauranteId` com flag on | 200 |
| SUPER_ADMIN + `restauranteId` com flag off | 403 |
| SUPER_ADMIN sem `restauranteId` | 400 (rota de módulo) |
| CONTADOR sem vínculo | 403 |
| Religar flag | dados anteriores intactos |
| Toggle da flag | gera registro de auditoria de→para |
Base unit: `apps/api/src/common/guards/modulo.guard.spec.ts`, `restaurante-modulos.service.spec.ts`. Integração com DB descartável exigida (ver checklist).

## 10. Criar um novo módulo (passo a passo)
1. Auditar se já existe módulo/flag equivalente; decidir nome `moduloXxx`.
2. `schema.prisma`: `moduloXxx Boolean @default(false) @map("modulo_xxx")`.
3. Migration aditiva nova (`prisma migrate dev --create-only`, revisar SQL) + down SQL fora de `prisma/migrations/`.
4. `RestauranteModulo` (decorator), `findEnabled`, `auth.service.ts` (claims), `AuthContext.tsx`, `UpdateRestauranteModulosDto`.
5. Controllers: `@Modulo('moduloXxx')` + guards na ordem da seção 2. Antes de expor qualquer rota do módulo a SUPER_ADMIN, implementar/promover `SuperAdminTenantGuard` para `common/guards` e exigir `restauranteId`; sem esse guard a rota de módulo não pode atender SUPER_ADMIN.
6. Auditoria no `updateModulos` (seção 8).
7. UI: item de menu condicionado à flag; toggle em `admin/restaurantes/page.tsx`.
8. Testes da seção 9 + validar migration do zero.
9. Seed: não ligar por padrão.
10. PR com Reviewer distinto do executor usando `docs/CHECKLIST-REVISAO-AGENTES.md`.

## 11. Exceções documentadas
- `moduloFuncionarios` `@default(true)` e `moduloAlmoxarifadoEpi` `@default(true)` (confirmado no schema): módulos pré-existentes/homologados; default true preserva comportamento. `moduloPonto` default `false` (opt-in por rollout, comentário `ponytail` no schema).
- Nenhuma outra exceção sem registro aqui.

## 12. Auditoria de módulos existentes

Auditoria incorporada em 20-11-2026, somente leitura, no commit-base `d04b6bd15c68db302ca21d5cd39d9803ff30adc6`. Escopo: módulos existentes no próprio worktree; nenhuma alteração de código, migration, banco, Railway ou legado.

| Módulo / superfície | Evidência verificada | Resultado |
|---|---|---|
| Ponto | `ponto.controller.ts`, `escala.controller.ts`, `espelho.controller.ts`, `banco-horas*.controller.ts` usam `@Modulo('moduloPonto')` e `AuthGuard, RolesGuard, TenantGuard, ModuloGuard` | Proteção para usuários vinculados; P0 SUPER_ADMIN abaixo |
| Funcionários | `usuarios`, `convites`, `areas`, `listas`, `atestados`, `ausencias`, `contador` usam `moduloFuncionarios` | Proteção para usuários vinculados; P0 SUPER_ADMIN abaixo |
| Almoxarifado/EPI | flag existe no schema; candidata `fix/issue-44-superadmin-modulo` (`4c741b3`) altera o `ModuloGuard` comum para usar `restauranteId` de SUPER_ADMIN quando informado; ainda fora de `develop2` | Candidata não homologada neste worktree |
| Catálogo fornecedor | candidata `1a629a6` aprovada: UI consulta a flag do restaurante selecionado e falha segura sem flag; código de catálogo está fora do commit-base auditado | Revisão da flag aprovada; integração não autorizada neste documento |
| Toggle de módulos | `RestaurantesService.updateModulos` chama apenas `restaurante.update` | P1 de auditoria abaixo |

### Findings registrados

- **P0 — bypass global de módulo para SUPER_ADMIN.** `apps/api/src/common/guards/modulo.guard.ts:27` retorna `true` antes de resolver `restauranteId` ou consultar a flag. Assim, controllers existentes com `@Modulo` não cumprem a regra de flag por restaurante para SUPER_ADMIN. A candidata `fix/issue-44-superadmin-modulo` altera o guard comum, mas permanece fora do commit-base auditado.
- **P1 — alteração de flag sem trilha de auditoria.** `apps/api/src/modules/restaurantes/restaurantes.service.ts:96-99` atualiza flags sem ler valor anterior, transação ou criar `AppLog`. O modelo `AppLog` existe em `schema.prisma`, mas não é usado nesse fluxo; a obrigação normativa consta na seção 8.
- **P1 — evidência de integração ainda pendente.** A matriz da seção 9 exige DB descartável e cenários A/B, SUPER_ADMIN ligado/desligado/sem tenant. Esta auditoria verificou caminhos e código estático; não executou DB, Railway ou banco real. Portanto não constitui homologação dos módulos existentes.

Caminhos citados nesta seção foram verificados presentes no worktree `docs-governanca-modulos`; `legacy/` permaneceu fora do escopo.
