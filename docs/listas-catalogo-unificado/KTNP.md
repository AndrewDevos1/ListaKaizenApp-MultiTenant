# KTNP — Catálogo unificado em listas (P1)
Programa #162 | Decisão de 09/12/2026 | Aceite @AndrewDevos1
Base homologada: 7ce68cf52deb5b2f51526ecb6a2ab685745b2f14
Branch autorizada: feature/listas-catalogo-unificado

## K — Contexto e diagnóstico
O proprietário não consegue localizar produtos pelo termo digitado no modal Lista Mãe → Buscar no Catálogo, identificar fornecedores ou comparar preços. O contrato usado pela UI (GET /v1/items?nome=...) não é aceito pelo endpoint de listagem; /v1/items/search?q=... existe, mas usa contains insensitive e limite 20, sem retornar nome do fornecedor. O modal exibe apenas nome/unidade. Além disso, o fluxo addFromCatalog envia nome/unidade e engole erros; addItemByNome pode escolher o primeiro homônimo de outro fornecedor/unidade. Confirmado por leitura da main; verificar com execução e testes.
No modal Nova Lista → Itens visto nas capturas, limao e limão mostraram conjuntos disjuntos (2 e 4 resultados). A tela coincide com a referência legacy/ (SeletorItensUnificado), mas o ambiente dos prints não foi comprovado. A main MultiTenant tem formulário Nova Lista simples, sem aquela etapa. Mapear o fluxo real e recuperar paridade mínima de seleção inicial, sem editar legacy.
A não localização de itens recém-importados é relato a reproduzir, não prova de perda de dados. Testar importação confirmada e visibilidade no tenant correto.

## T — Resultado e escopo aprovados
- #163 CAT-01: inventário/reprodução, origem de telas, contrato mínimo.
- #164 CAT-02: busca API unificada, normalização de acentos/caixa/espaços, filtro de origem/fornecedor, paginação/ordenação, dados de preço e unidade, importação recém-confirmada.
- #165 CAT-03: vincular pelo itemId real; quantidades, duplicatas, validações, erros e atomicidade/recuperação.
- #166 CAT-04: seletor compartilhado nas listas existentes; nome original, unidade, fornecedor/origem, código, preço de referência BRL e data quando conhecida, filtros e seleção persistente.
- #167 CAT-05: seleção inicial no fluxo Nova Lista do MultiTenant; preservar criação vazia, área, descrição, edição posterior.
- #168 CAT-06: integração, testes, revisão independente, backup/restore sintético e única candidata local para aceite.

## N — Invariantes
1. Mesma busca para limao, limão, LIMÃO com filtros idênticos; não remover acentos dos dados armazenados. Não devolver todos os itens para pesquisa não correspondente. Evitar SQL inseguro e respostas fora de ordem. Paginação e contagem coerentes; nenhuma correspondência escondida silenciosamente.
2. Preservar catálogo e identidade de fornecedor por ID; item sem fornecedor permanece sem fornecedor. Origem restaurante/global não significa fornecedor. Itens inativos não selecionáveis; isolamento por restaurante e RBAC, inclusive personificação autorizada. Nunca vincular ID de outro tenant.
3. Preço atual cadastrado != cotação nova/garantida. Exibir valor nulo como não informado; zero legítimo é diferente. Não inventar datas, converter preços entre unidades arbitrariamente, alterar preço/histórico ao adicionar à lista ou ordenar kg/un como equivalentes.
4. Não perder seleção/quantidades ao trocar filtro/página/etapa. Duplicatas e erros visíveis; registrar exatamente o item escolhido. Criar lista com itens por IDs e criar lista vazia devem funcionar. Preservar cadastro manual, importações, listas existentes, áreas, estoque e históricos.
5. UI responsiva, acessível, claro/escuro. Reutilizar o componente e serviço; evitar refatoração ampla, dependência desnecessária ou mudança em cadastro de fornecedores #161.
6. Preservar release homologada RH/Ponto, Node 22.22.2, npm 11.7.0 e lockfile. Sem alterar legacy, skills, memórias, main/develop/railway, Railway/configuração real, dados reais, credenciais ou produção. Sem force push ou git clean/reset destrutivos.
7. Banco exclusivamente sintético e isolado. Se precisar migração, aditiva/justificada, com restore e compatibilidade de produção avaliados sem executar em produção. Não usar extensão SQL que dependa de privilégio não verificado sem alternativa e plano.
8. **Aceite humano é gate de promoção; publicação na feature não é cutover.** Nenhum merge/push em develop/main/railway até aprovação explícita separada.

## P — Operação
Ler AGENTS.md e #162–#168. Criar worktree exclusiva, preservar estado atual/backup, verificar refs e portas. CAT-01 primeiro, CAT-02 e CAT-03 podem trabalhar em paralelo após alinhar contrato/ownership de arquivos. CAT-04 consome contratos; CAT-05 reutiliza seletor; CAT-06 integra e revisa independentemente. WIP=1 na integração. Usar Node/npm fixados e PostgreSQL Docker sintético, navegador real. Não encerrar após achado corrigível; corrigir, testar e revisar. Publicar feature e documentação de evidências no SHA exato, deixar runtime privado acessível, apresentar roteiro único de homologação. Nenhum deploy Railway agora. 
