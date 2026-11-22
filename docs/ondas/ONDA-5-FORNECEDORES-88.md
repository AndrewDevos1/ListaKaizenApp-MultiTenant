# #88 — Cadastro e importação de fornecedores

CRUD administrativo por tenant em `/admin/fornecedores`, com campos do legado, ativação/inativação, associação a listas do mesmo restaurante, busca, filtros, exportação CSV e acesso ao catálogo por fornecedor.

A importação exige CSV RFC 4180 com cabeçalho `Nome,Contato,Meio de Envio[,Responsável][,Observação]`, valida o arquivo antes de persistir fornecedores, grava preview com validade de 24 horas e confirma por token idempotente, escopado ao tenant e ao administrador. Linhas inválidas e duplicadas são exibidas; somente `NOVO` é inserido, sem sobrescrever cadastros existentes.

Migração: `20261122180000_fornecedores_cadastro_importacao`. A unicidade é `(restaurante_id, nome_normalizado)`; trigger no banco impede relação fornecedor-lista entre restaurantes distintos.
