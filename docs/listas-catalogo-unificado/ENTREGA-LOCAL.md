# Candidata de integração local — #162–#168

## Atualização de 15/12/2026

A branch incorpora a main em `734ee86` e mantém os commits anteriores. A busca e a gravação usam a mesma regra de disponibilidade. Com Funcionários desligado, as listas continuam operacionais. Com Catálogo de fornecedor desligado, a seleção oferece itens próprios e preserva os vínculos existentes sem expor dados comerciais do fornecedor.

Os builds de shared, API e Web passaram com Node 22.22.2 e npm 11.7.0. O navegador foi testado com HTTP sintético em 1365 × 850 e 375 × 812, incluindo troca de conta entre abas, fornecedores homônimos, quantidades e reenvio. A revisão independente motivou correções na troca de sessão, nos filtros inválidos, na geração da chave de reenvio e na renomeação de itens próprios. O PR registra as verificações no SHA publicado, inclusive as pendências. A homologação humana e a publicação em produção permanecem separadas.

Para testar os dois fluxos ponta a ponta no laboratório, use Web em 127.0.0.1 na porta 3034 com proxy `/api` para a API na porta 3035. Use as duas variáveis de banco abaixo, CFT_BROWSER_EXECUTABLE apontando para o Chromium e execute `node apps/api/scripts/catalogo-listas.browser.cjs` na raiz. O teste cria dados exclusivamente na base local descartável do catálogo.

## Histórico da primeira versão, em 09/12/2026
Implementação inicial publicada somente em `feature/listas-catalogo-unificado`, base `7ce68cf52deb5b2f51526ecb6a2ab685745b2f14`. Commits de implementação: `3d2196d` (API/vínculo), `8734d54` (seletor/fluxos), `71a5aa8` (reenvios e testes HTTP), mais esta revisão/documentação.

**Não é READY_FOR_FINAL_HUMAN_ACCEPTANCE ainda.** Status: IMPLEMENTED / PENDING_FULL_LOCAL_VERIFICATION. O ambiente de autoria não consegue clonar GitHub pela rede, instalar dependências ou executar Docker/PostgreSQL e não tem subagentes de desenvolvimento independentes. O código foi escrito e publicado diretamente pelo GitHub; não foi feito merge, deploy nem consulta ao banco real.

## Evidência da primeira versão
Os dois helpers de catálogo foram copiados e seus Git blob hashes comparados com os blobs publicados:
- API `apps/api/src/modules/items/catalogo-listas.ts`: 0e6070c753919d4a5e1d2444ac505ea781a2caf9.
- Web `apps/web/src/lib/catalogo-listas.ts`: bca3e1ba39c775427a1189f0165dde21428c15f0.
Compilação isolada TypeScript strict e execução Node 22.16.0, **8/8 grupos PASS**: normalização de acentos/caixa/espaços e nomes intactos; ausência de resultados irrelevantes; filtros fornecedor/origem/código; paginação estável; ordenação por unidade equivalente com zero/nulo; payload por IDs exatos/decimal; quantidades inválidas/duplicadas; formatação preço zero/ausente.
Os testes Jest, integração HTTP/Prisma/PostgreSQL, build completo, lint, E2E navegador real e revisão independente permanecem pendentes de execução no ambiente local. Não declarar esses testes aprovados a partir de inspeção estática. Não fechar os tickets.

## Contratos adicionados
- GET /api/v1/items/catalogo-listas: q, origem, fornecedorId, unidade, ordenar, pagina, tamanho. ADMIN/SUPER_ADMIN, tenant efetivo. Busca não depende de extensão SQL privilegiada. A projeção restrita aos itens ativos do tenant é normalizada, filtrada e paginada na API; para catálogos excepcionalmente grandes, medir desempenho e avaliar índice/consulta normalizada antes de escalar. Preço/histórico do catálogo são somente leitura.
- POST /api/v1/listas/:id/itens-catalogo: itens [{itemId, quantidadeMinima}]. Transação; duplicatas ignoradas sem sobrescrever quantidade, retornando contagens explícitas. IDs de outra conta/tenant, inativos e fornecedores inativos rejeitados.
- POST /api/v1/listas/com-catalogo: nome, descricao?, areaId?, colaboradorIds?, chaveIdempotencia UUID4, itens []. Criação e vínculos atomicamente; chave reaproveitada ao repetir a mesma tentativa, escopo tenant/usuário, advisory lock e marcador transacional em app_logs. Preserva idempotência enquanto o marcador for mantido; limpar logs de auditoria invalida essa proteção histórica. Não introduz migração.
- GET Lista Mãe inclui fornecedor e preço do item vinculado; renomear item de fornecedor por coincidência de nome não é permitido. A edição de nome deve ocorrer no catálogo correspondente. Não modifica fluxos manuais/importação antigos.
- Seletor compartilhado: filtros, estado de consulta, cancelamento de respostas antigas, seleção persistente, quantidade mínima, preço unitário e origem, IDs já vinculados. Nova Lista possui etapas Informações/Itens e aceita lista vazia.

## Baixar no Mac (sem alterar sua branch atual)
A partir do clone existente do repositório:
```bash
git remote -v
git fetch origin --prune
git worktree list
git worktree add ../kaizen-catalogo-teste -b teste-local-catalogo-162 origin/feature/listas-catalogo-unificado
cd ../kaizen-catalogo-teste
git rev-parse HEAD
```
Se o diretório/branch de teste já existir, entre nele e use `git status` e `git pull --ff-only origin feature/listas-catalogo-unificado`, somente quando estiver limpo. Não descarte alterações locais.

## Ambiente sintético
Se não houver laboratório sintético disponível, com Docker ativo e Node/npm na versão fixada (22.22.2 / 11.7.0), use um container novo com porta local livre. Não use credenciais/URLs Railway, não execute seed no banco real.

```bash
docker run --name kaizen-catalogo-pg -d \
  -p 127.0.0.1:55484:5432 \
  -e POSTGRES_USER=kaizen_test \
  -e POSTGRES_PASSWORD=kaizen_local_only \
  -e POSTGRES_DB=kaizen_catalogo_test \
  -v kaizen-catalogo-pgdata:/var/lib/postgresql/data \
  postgres:17.12
docker exec kaizen-catalogo-pg pg_isready -U kaizen_test -d kaizen_catalogo_test

export DATABASE_URL='postgresql://kaizen_test:kaizen_local_only@127.0.0.1:55484/kaizen_catalogo_test'
export TEST_DATABASE_URL="$DATABASE_URL"
export JWT_SECRET="$(openssl rand -hex 32)"
export INTERVALO_LEMBRETE_ENABLED=false
export REQUIRE_DB_INTEGRATION=1

node -v
npm -v
npm ci
npm run build --workspace=shared
npm exec --workspace=api -- prisma migrate deploy
npm run db:seed --workspace=api

npm run test --workspace=api -- --runInBand catalogo-listas catalogo-lista
npm run test --workspace=web
npm run build --workspace=api
npm run build --workspace=web
```
Não reutilize container de outro projeto. Se já existir kaizen-catalogo-pg, confira sua identidade/porta/volume e inicie-o em vez de recriá-lo. O seed acima é exclusivamente sintético. Para regressão completa API use `npm run test --workspace=api -- --runInBand` com DB descartável e as mesmas variáveis. Inspecione qualquer falha, não force aprovação.

## Subir aplicação
Terminal API, na worktree de teste (variáveis explícitas, não carregar .env de produção):
```bash
export DATABASE_URL='postgresql://kaizen_test:kaizen_local_only@127.0.0.1:55484/kaizen_catalogo_test'
export JWT_SECRET="$(openssl rand -hex 32)"
export INTERVALO_LEMBRETE_ENABLED=false
export PORT=3035
export CORS_ORIGINS='http://localhost:3034,http://127.0.0.1:3034'
npm run dev:api
```
Terminal Web:
```bash
export NEXT_PUBLIC_API_URL='/api'
export INTERNAL_API_URL='http://127.0.0.1:3035'
npm exec --workspace=web -- next dev --port 3034 --hostname 127.0.0.1
```
URL: http://localhost:3034/login. Contas do seed sintético: admin@demo.com / admin123. Nunca use esta senha em produção. Se as portas estiverem ocupadas, selecione portas livres e ajuste CORS/API URL em conjunto.

## Homologação
Após gates técnicos, seguir PROTOCOLO-HOMOLOGACAO.md. Como preparação, cadastrar três fornecedores sintéticos ou usar os do seed e importar, separadamente, CSVs com cabeçalho `codigo;nome;unidade;preco`; exemplos de linhas: `L1;LIMAO TAITI;kg;5,90`, `L1;Limão Taiti;kg;7,50`, `L1;Limão Taiti;un;1,50`. Conferir também itens sem preço e fornecedor. Selecionar um fornecedor específico, conferir o nome/valor depois de adicionar à Lista Mãe e testar Nova Lista com os mesmos itens. Não usar produção para testar batidas ou gravar fixtures.

Cutover permanece bloqueado até gates, aceite e autorização expressa do proprietário. #161 e pendências de infraestrutura anteriores permanecem fora do escopo.
