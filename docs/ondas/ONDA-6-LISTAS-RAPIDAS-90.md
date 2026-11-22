# ONDA 6 — Listas rápidas #90

## Escopo

Colaborador cria, consulta e altera exclusivamente as próprias listas rápidas no próprio restaurante. Rascunhos aceitam item de catálogo validado no tenant ou item temporário sem criar `Item` global.

## Contrato local

- `GET /v1/collaborator/listas-rapidas` lista somente `usuarioId` autenticado.
- detalhe, inclusão, edição, remoção, exclusão e compartilhamento têm filtro `restauranteId + usuarioId`.
- mutações de item/lista exigem `RASCUNHO`.
- prioridades aceitas: `baixa`, `prevencao`, `normal`, `alta`, `urgente`.
- submissão exige item e usa `updateMany` condicional para uma única transição `RASCUNHO` para `PENDENTE`.
- compartilhamento retorna texto persistido; Web apenas copia e monta URL `wa.me`, sem provedor ou alegação de entrega.

## Validação

Testes unitários de serviço cobrem isolamento de dono, edição/remoção de rascunho, prioridade, compartilhamento e transição condicional. Ambiente atual não contém `node_modules`; Jest interrompe antes de executar por ausência de `ts-jest`. Browser acceptance bloqueada: sem harness/vault autenticado.
