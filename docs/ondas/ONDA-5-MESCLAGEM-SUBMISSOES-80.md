# #80 — Mesclagem rastreável de submissões

Escopo local. Preview valida seleção integral, não persiste. Geração exige `Idempotency-Key` UUID, bloqueia submissões em ordem, revalida, registra snapshot, texto, participantes e `AppLog`. Não integra envio nem confirma entrega.

Migração: `20261122160000_mesclagens_submissoes`.
