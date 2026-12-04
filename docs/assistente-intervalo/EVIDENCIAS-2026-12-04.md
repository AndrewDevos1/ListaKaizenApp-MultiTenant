# Entrega incremental INT — 04/12/2026

**Programa:** KZN-INT-WEBPUSH-20261204. **Coordenadora:** #136.

**Branch:** `feature/assistente-intervalo-webpush`. **Estado:** PARTIAL — implementação independente revisada; próxima execução no Hermes.

## Resultado desta etapa

A API e a interface reutilizam o Web Push existente com reconciliação da inscrição por conta, proteção de troca de identidade, coordenação entre abas, validação de destinos e resultados por inscrição. Não houve nova dependência no monorepo, migration, worker ou alteração de apuração de ponto. A pesquisa de pg-boss ganhou um preflight executado sem banco.

O [commit de transporte/API](https://github.com/AndrewDevos1/ListaKaizenApp-MultiTenant/commit/ffec6a8d1270ec2905e722fd0552b2a021be8386) corresponde à árvore testada `6ae6fd84b3f6b2c4c86f9aa0c808f8aefd652bfb`. O checkpoint consolidado do navegador e documentos está registrado no comentário de handoff da issue #136. A publicação usa somente a feature, sem force push.

**Não é READY_FOR_FINAL_HUMAN_ACCEPTANCE.** Ainda faltam agendador aprovado, persistência/worker, opt-in por pausa, cancelamento por RETORNO/correção, testes PostgreSQL e browser reais e entrega Android/desktop.

## Evidência executada

Toolchain: Node 24.22.3, npm 11.19.1, TypeScript 5.9.3, Prisma 6.19.2. Dependências do projeto instaladas pelo lockfile com `npm ci --ignore-scripts --no-audit --no-fund`; Prisma Client gerado explicitamente, sem conexão com banco.

| Gate | Resultado | Limite |
| --- | --- | --- |
| API unitária completa, excluindo arquivos `*.integration.spec.ts` | **65 suítes, 519 testes PASS** | Prisma e transporte substituídos por mocks onde previstos nas suítes. |
| Scripts TypeScript do comando de teste Web | **6 scripts PASS**, exit 0 | Normalização, atualizaçãoPOP, download privado, logout, contexto e auditoria de personificação. Não somados artificialmente ao contador de casos abaixo. |
| Testes Web do comando existente, exceto o arquivo que exige Chromium | **95 testes PASS**, zero falhas/skips | UI/contratos em Node/VM; não navegador real. |
| PWA/cache existente, arquivo separado | **4 testes PASS** | Não há fila offline de mutações nem replay de batidas. |
| Fatia anterior de intervalo/jornada | **30 testes API +12 testes de Meu ponto PASS** | Já incluídos nos totais anteriores; não somar novamente. |
| Build shared | **PASS** | `npm run build --workspace=shared`. |
| Build API | **PASS** | `npm run build --workspace=api`, incluindo Prisma generate/Nest. |
| Build Web | **PASS** | `NEXT_TELEMETRY_DISABLED=1 npm run build --workspace=web`, compilação, lint, tipos e 44 páginas geradas. |
| Lint API | **PASS**, zero erros | Executado sem `--fix`. |
| Lint/tipos Web | **PASS**, zero erros; 19 warnings existentes | Nenhum warning novo nos arquivos desta fatia. |
| Revisão independente | **GO para a fatia isolada** | Inspeção e reprodução em VM; não autoriza promoção ou produção. |
| Preflight pg-boss | **PASS limitado** | Pacote/imports/tipos/audit isolado; [relatório](./PREFLIGHT-PG-BOSS.md). |

Uma primeira tentativa de build Web encontrou uma regra de hooks no harness de um teste novo. O harness foi corrigido sem desabilitar a regra; a execução final de build passou. A revisão também encontrou e corrigiu normalização no DELETE, perda de Retry-After, operações antigas afetando nova sessão e reentrância do Web Lock no 401. Os resultados da tabela referem-se ao código corrigido.

## Reprodução

Na raiz do checkout, após instalar dependências e gerar Prisma Client:

```bash
npm run build --workspace=shared
npm test --workspace=api -- --runInBand --testPathIgnorePatterns='\.integration\.spec\.ts$'
npm run build --workspace=api
NEXT_TELEMETRY_DISABLED=1 npm run build --workspace=web
node --test apps/web/src/lib/offline-pwa.test.mjs
```

A verificação Web executou todos os segmentos do `scripts.test` de `apps/web/package.json`, removendo **somente da invocação local** `src/app/admin/ponto/page.ui.test.mjs`, porque esse arquivo exige um executável Chromium real. O comando versionado e o teste não foram enfraquecidos ou removidos. No Hermes, executar o comando integral com `CFT_BROWSER_EXECUTABLE` apontando ao Chromium homologado.

Para repetir apenas a fatia focal:

```bash
node --test \
  apps/web/src/app/collaborator/ponto/page.test.mjs \
  apps/web/src/contexts/AuthContext.test.mjs \
  apps/web/src/lib/push-subscription.test.mjs \
  apps/web/src/lib/push-worker.test.mjs
```

Essa fatia focal tem 56 testes, todos aprovados e já incluídos nos 95; ela não é uma segunda contagem de cobertura.

## Revisão independente de concorrência

O revisor executou duas instâncias VM com sessionStorage separado e localStorage/PushManager/lockFIFO compartilhados. Confirmou que logout A preserva inscrição B, ator desconhecido não remove B e logout B remove a própria inscrição. Confirmou também que 401 recebido dentro do lock libera a requisição e permite a revogação, em vez de aguardar um cleanup que depende do mesmo lock.

Hashes SHA-256 dos dois arquivos usados nessa reprodução, conferidos pelo coordenador:

```text
955b4ffafe0995b73a21c6853c2f60cd2de76430aeb696e38875f4b3bebb7a6c  apps/web/src/lib/push-subscription.ts
e9ef9e8abf1eab72c8ccf87e05e9ffe1e9f6ba0b4f885a2f1300c5ab7b8287e7  apps/web/src/lib/api.ts
```

A simulação não comprova coordenação no Android/iOS, comportamento do provedor, tela bloqueada ou entrega após encerrar a aba. Esses casos permanecem no protocolo humano e nos gates do Hermes.

## Bloqueios deste host e trabalho restante

- **PostgreSQL Docker: BLOCKED.** CLI Docker e socket padrão não estão disponíveis neste host. Não foi instalado banco nativo nem usado banco externo como substituto. Não houve execução de integração, migration ou spike com conexão.
- **Chromium real: BLOCKED.** O wrapper `/usr/bin/chromium` não encontra seu binário. A tentativa de instalar Chromium pelo Playwright em diretório temporário isolado recebeu HTTP 403 `Site Unavailable` do CDN oficial. Não foram contornadas restrições ou alterados os gates existentes.
- **Web Push real: NOT_TESTED.** Nenhuma chave VAPID de produção foi consultada e nenhum aviso foi enviado a um aparelho. Aceites de provedor nos testes são mocks.
- **Node de implantação: NOT_VERIFIED.** O pacote pg-boss exige 22.12 ou superior; o projeto declara 18 ou superior. Preflight Node 24 não confirma a implantação.
- **Fila e fluxo completo: NOT_IMPLEMENTED.** Não há endpoint de lembrete, jobs persistidos, migration da fila ou botão de opt-in por pausa. O [contrato](./CONTRATO-WEB-PUSH.md) prepara essa integração, inclusive seleção do dispositivo.

O Hermes deve continuar #137, validar a fatia de #138 em PostgreSQL/browser, integrar #139–#141 e executar #142. Somente então entregar #143 com runtime sintético ativo, HTTPS seguro, roteiro, credenciais e backup, para uma única homologação Android/desktop do proprietário. Não encerrar issues por esta entrega parcial. Débitos antigos de integração 401/403 não foram reclassificados como PASS.

Main/develop, Railway, produção, legacy e skills ficaram fora das alterações desta etapa. A autorização continua restrita à candidata.
