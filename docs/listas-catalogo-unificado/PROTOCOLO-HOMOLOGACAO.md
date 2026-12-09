# Protocolo de homologação — #162

## Gates técnicos (Hermes, antes da entrega)
- [ ] Conferir refs e base, worktree isolada, backup de alterações locais e DB sintético. Node 22.22.2/npm 11.7.0. Manter main/develop/railway intactas.
- [ ] Reproduzir bug de Lista Mãe e mapear fluxo Nova Lista no MultiTenant; confirmar URL/artefato. Usar legacy apenas como referência de paridade.
- [ ] Semear fornecedor A/B/C e itens de restaurante com exemplos homônimos, limão/limao, códigos, unidade kg/un/dz, preço decimal diferente/nulo/zero válido, itens inativos e segundo tenant. Importar catálogo sintético pelo fluxo oficial, confirmar e buscar imediatamente. Nenhum dado real.
- [ ] Consultar limao, limão e LIMÃO com mesmos filtros: mesmo conjunto completo, sem irrelevantes; testar não encontrado, espaços, paginação, termo/código e respostas antigas atrasadas. Filtro por fornecedor/origem e disponibilidade após importação.
- [ ] Nome original, unidade, fornecedor/origem, preço BRL e ausência explícita; não tratar preço como cotação nova, comparar apenas unidades equivalentes; histórico não modificado por seleção.
- [ ] Seleção por ID exato de homônimo B, seleção múltipla, quantidades mínimas, filtro/página/etapa; adicionar em Lista Mãe e criar Nova Lista com os mesmos itens. Conferir persistência no DB e UI após recarga, não apenas status HTTP.
- [ ] Criar lista vazia, cancelar, editar posteriormente, cadastro manual e importação anteriores. Duplicatas, erro parcial/lote, retry e concorrência não geram vínculos errados ou lista órfã silenciosa.
- [ ] Segurança: IDs/listas de outro tenant, inativos, roles não autorizadas, personificação válida e inválida; nenhuma leitura/mutação cruzada.
- [ ] E2E real autenticado com PostgreSQL Docker: desktop e viewport mobile, claro/escuro, teclado, carregamento, vazio, erro, seleção. Unit/integration API, Web, shared; typecheck/lint/build e regressão de listas/estoque/catálogo/histórico/RH/ponto/Web Push. Registrar números e skips/falhas honestamente.
- [ ] Revisão independente do SHA final; corrigir e repetir gates. Sem segredo novo, sem artefato gerado no Git. Backup Git e dump sintético com checksum e restauração em DB descartável separado. Documentar migrations/compatibilidade caso necessárias.
- [ ] Confirmar branch remota, SHA do build realmente servido, URL local e HTTPS privada quando disponível (Tailscale Serve, sem Funnel), serviços vivos e instruções de acesso sintético por canal seguro. Nunca apontar domínio de produção como candidata.
- [ ] Evidências e tickets atualizados, READY_FOR_FINAL_HUMAN_ACCEPTANCE somente com gates verificáveis. Issues não fechadas antes do aceite.

## Uma única homologação do proprietário
1. Abrir aplicação de teste, entrar como admin sintético e importar catálogo de um fornecedor sintético com itens de exemplo. Confirmar importação e localizar fornecedor.
2. Abrir Lista Mãe → Buscar no Catálogo. Pesquisar limao, limão e LIMÃO; confirmar mesmo conjunto, sem abacaxi/acelga irrelevantes. Pesquisar termo inexistente.
3. Filtrar origem/fornecedor. Comparar três homônimos, preço por unidade, nome do fornecedor e código; ver ausência explícita em item sem preço. Selecionar fornecedor B e quantidade mínima. Alternar filtro/busca e conferir seleção preservada.
4. Adicionar, recarregar lista e confirmar produto do fornecedor B e quantidades corretos; repetir sem criar duplicata.
5. Criar Nova Lista com seleção inicial usando mesmo catálogo, conferir itens e preços/vínculos; testar criação vazia e lista existente.
6. Verificar visual em desktop e Android/mobile (tema claro/escuro), ausência de regressões perceptíveis. Aprovar candidata ou registrar defeito; se defeito, Hermes corrige e reentrega sem cutover.

## Gate futuro, separado, de produção
Aceite funcional não equivale automaticamente a deploy: proprietário autoriza cutover após homologação. Hermes então verifica backup fresco/restauração, migrações, rotação/revogação da credencial histórica exposta (não reproduzir), fonte oficial e Watch Paths de Front/Back incluindo raiz/lockfile/.node-version/packages, Node fixado, SHA ativo, logs e rollback. Domínios oficiais: https://gestao-kaizen.up.railway.app/ e https://gestao-kaizen-back.up.railway.app/api . Não confundir com legado. Nenhuma operação de produção nesta sprint de homologação.
