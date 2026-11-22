# #115 — revisão administrativa e arquivo

- Migração forward-only `20261122190000_lista_rapida_revisao_arquivo`: resposta administrativa, autor da decisão, tempos de resposta/arquivo, arquivador, status anterior.
- Admin decide somente `PENDENTE`; decisão registra mensagem, admin e horário. Reversão retorna a `PENDENTE` preservando auditoria.
- Arquivo aceita somente `APROVADO`/`REJEITADO`, salva decisão anterior; desarquivo restaura exatamente a decisão e preserva itens/auditoria.
- Itens administrativos somente em `PENDENTE`; descarte/restauração são explícitos e idempotentes. Compartilhamento não inclui descartados.
- Exclusão administrativa somente para `ARQUIVADO`.

Validação pendente: dependências locais inexistentes (`jest`/Prisma/Next não instalados); browser indisponível.
