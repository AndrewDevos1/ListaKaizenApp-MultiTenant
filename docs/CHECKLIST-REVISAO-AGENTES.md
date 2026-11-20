# Checklist de revisão (agentes Reviewer)

Reviewer ≠ executor. Marque cada item com evidência (comando + saída real). Resumo vazio ou "ok" sem saída não é evidência: reprovar.

## Governança de módulos (ver `docs/ARQUITETURA-MODULOS-MULTITENANT.md`)
- [ ] Flag por restaurante; novo módulo `@default(false)` (ou exceção documentada).
- [ ] `RolesGuard` + `TenantGuard` + `@Modulo`/`ModuloGuard` no backend, ordem correta; não depende da UI.
- [ ] SUPER_ADMIN: `restauranteId` explícito, respeita flag; sem tenant falha.
- [ ] Desativar não apaga/altera dados (sem cascade/limpeza).
- [ ] Mudança de flag auditada (quem/quando/de→para).
- [ ] Testes: ativação, desativação, acesso indevido, tenant A/B, SUPER_ADMIN on/off/sem tenant.
- [ ] Módulo existente: auditoria prévia presente; sem migração em massa; comportamento homologado preservado.
- [ ] `legacy/` intocada.

## Banco e migrations
- [ ] DB de teste descartável validado por URL parseada (`new URL`): host local (`localhost`/`127.0.0.1`) e nome terminando em `_test`. Não regex/substring.
- [ ] `REQUIRE_DB_INTEGRATION=1`: zero suites skipped (contar skipped na saída do jest).
- [ ] `prisma migrate deploy` num DB vazio (do zero), depois `prisma migrate diff` = 0. DB já migrado não basta.
- [ ] Nenhuma migration aplicada foi editada (`git diff` em `prisma/migrations` só adiciona pastas).
- [ ] Down SQL versionado fora de `prisma/migrations/`; rollback = down SQL + `prisma migrate resolve --rolled-back`.

## Segurança e código
- [ ] Senha/segredos fora de logs, PDF e hash (incl. `solicitacao_hash`/idempotência).
- [ ] CORS permite header `Idempotency-Key` quando a API usa idempotência.
- [ ] Cargas independentes no front usam `Promise.allSettled` (uma falha não derruba a tela).
- [ ] `git diff --check` limpo; lint/tsc/jest do pacote afetado com saída anexada.
