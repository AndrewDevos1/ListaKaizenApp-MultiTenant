# #80 — Mesclagem rastreável de submissões

Escopo local. Preview valida seleção integral, não persiste. Geração exige `Idempotency-Key` UUID, bloqueia submissões em ordem, revalida, registra snapshot, texto, participantes e `AppLog`. A chave só reproduz payload canônico idêntico: IDs ordenados e título com espaços normalizados; qualquer alteração retorna 409. Não integra envio nem confirma entrega.

A tela habilita seleção somente para submissões APROVADAS, não arquivadas e não canceladas; selecionar todas preserva seleções elegíveis fora do filtro.

Migrações: `20261122160000_mesclagens_submissoes`, `20261122170000_mesclagem_submissao_hash_payload`.
