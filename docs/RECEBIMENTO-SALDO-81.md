# Recebimento com saldo transacional (#81)

Escopo: idempotência da confirmação de recebimento, atualização transacional do
saldo (`lista_item_ref.quantidade_atual`) e desfazer seguro. Migration:
`20261122140000_recebimento_saldo_idempotente`; correção forward-only de auditoria: `20261122150000_recebimento_desfeito_por_imutavel`.

## Regras implementadas

- **Confirmação** (`POST /v1/{admin|collaborator}/submissoes/:id/recebimento`)
  exige o header `Idempotency-Key` com UUID (400 caso ausente/inválido).
- Só pedidos `APROVADO` **selecionados** em `itensConfirmados` somam saldo:
  `quantidade_atual += qtd_solicitada` do pedido, na `lista_item_ref` da lista da
  submissão. Pedidos aprovados não selecionados são registrados com
  `confirmado = false` e sem delta. Selecionar pedido não aprovado → 400.
- Submissão `CANCELADO` bloqueia consulta, confirmação e desfazer (400), sem expor o recebimento.
- **Ordem de locks na transação**: `submissoes` → `recebimentos` → `lista_item_ref`
  (por `id` ascendente, `FOR UPDATE`).
- **Replay semântico**: se já existe recebimento não desfeito com a mesma seleção
  (mesma chave ou chave diferente, ex.: corrida colaborador × admin), a resposta é
  o recebimento existente com `replay: true`, sem reaplicar saldo e sem notificar.
  Seleção diferente → 409. Mesma chave em outra submissão do restaurante → 409.
- **Notificação** `RECEBIMENTO_CONFIRMADO` é enviada somente por quem de fato
  aplicou o recebimento (após o commit).
- Recebimento desfeito não pode ser reconfirmado (409).
- **Desfazer** (`DELETE .../recebimento`, admin) preserva o recebimento e marca
  `desfeito_em`/`desfeito_por_id`. Subtrai somente os `qtd_delta` persistidos, uma
  única vez, após checar que o saldo atual não ficará negativo. Saldo insuficiente
  ou item removido da lista → 409 sem alterar nada. Novo desfazer é replay
  (`replay: true`), sem subtrair de novo. Retorna `{ message, replay, recebimento }`.
- Recebimentos legados (anteriores à migration) não têm delta: nunca geram ajuste
  de saldo; sua "seleção" é derivada de `recebimento_itens.confirmado`.
- Efeito de mudança de comportamento: a segunda confirmação (outro papel) deixou
  de carimbar `confirmado_admin_*`/`confirmado_por_*`; o recebimento é imutável.

## Banco

- `recebimentos`: `chave_idempotencia`, `hash_confirmacao` (sha256 da seleção),
  `saldo_aplicado_em`, `desfeito_em`, `desfeito_por_id` (FK `usuarios`, SET NULL);
  único `(restaurante_id, chave_idempotencia)`.
- `recebimento_itens`: `lista_item_ref_id` (FK `lista_item_ref`, SET NULL),
  `qtd_delta`, `saldo_anterior`, `saldo_posterior`; único
  `(recebimento_id, lista_item_ref_id)`; CHECK delta tudo-ou-nada e `> 0`.
- Triggers `recebimento_itens_imutavel_trg` e `recebimentos_imutavel_trg` impedem
  alterar delta, saldos, `confirmado`, marcadores de idempotência e `desfeito_em`
  depois de gravados (o ref só pode virar NULL via `ON DELETE SET NULL`).

## Web

As duas páginas de recebimento (admin e colaborador) geram um UUID por tentativa,
reutilizado em reenvios após falha de rede/5xx/409 e descartado em sucesso/replay
(ou em falha definitiva 400/401/403/404/422). Envio duplo é bloqueado (ref síncrona
+ `disabled`). A tabela mostra Delta (`+qtd`) e Saldo (`anterior → posterior`). Na
página admin, negativa do desfazer mantém tela, seleção e recebimento; desfazer com
sucesso exibe o recebimento como "desfeito".

## Fora de escopo

Reversão de aprovação/edição de submissão após recebimento aplicado não foi
alterada nesta issue.
