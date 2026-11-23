# Portal contador: leitura protegida

Leituras de ponto, espelho, documentos e download adquirem `pg_advisory_xact_lock(contadorId, restauranteId)` dentro de transação. O vínculo e a permissão são validados após o lock; operações que executam I/O ou cálculo externo são revalidadas antes de retornar. Configurações e revogações usam a mesma chave, tornando a revogação ordenada contra leituras iniciadas concorrentemente.

Downloads usam armazenamento privado por descritor Linux com `O_NOFOLLOW`, chave canônica e hash SHA-256 revalidado antes de servir bytes. Respostas usam `Cache-Control: no-store` e `X-Content-Type-Options: nosniff`.
