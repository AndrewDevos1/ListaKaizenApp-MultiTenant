# ONDA 6 — Checklists #121

## Entrega

- Checklist nasce de submissão `APROVADO`/`PARCIAL` ou lista rápida `APROVADO`.
- Uma origem por checklist: restrição PostgreSQL, FKs, índices únicos parciais.
- Itens preservam snapshots de nome, unidade e observações; itens temporários não exigem catálogo.
- Conversão ignora descartados, rejeita lista vazia ou quantidade negativa.
- Criação por submissão bloqueia origem, relê estado, inclui apenas pedidos `APROVADO`; unicidade resolve corrida.
- Finalizar, reabrir e marcar respeitam estado `ABERTO`; toggle bloqueia checklist/item na mesma transação.
- Migração posterior preenche snapshots de checklists históricos somente pelas fontes relacionais disponíveis.
- Detalhe gera, copia ou abre texto codificado em `wa.me`; nenhuma mensagem é enviada.

## Rotas

- `POST /v1/admin/checklists` — `{ submissaoId }`
- `POST /v1/admin/listas-rapidas/:id/converter-checklist` — `{ nome?, observacoes? }`
- `GET /v1/admin/checklists`, `GET /v1/admin/checklists/:id`
- `GET /v1/admin/checklists/:id/whatsapp`
- `PUT /v1/checklist-itens/:id/marcar`
- `PUT /v1/admin/checklists/:id/finalizar`, `PUT /v1/admin/checklists/:id/reabrir`

Todas exigem `ADMIN` ou `SUPER_ADMIN` e tenant selecionado.

## Validação

`apps/api/test/checklists.e2e-spec.ts` cobre conversão temporária/descartada, invalidação sem escrita, RBAC/tenant, snapshots, submissão, corrida e estados.
