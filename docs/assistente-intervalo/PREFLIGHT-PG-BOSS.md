# Preflight pg-boss 12.41.0 — evidência sem banco

**Data:** 04/12/2026. **Issue:** #137, vinculada à coordenadora #136.

**Resultado:** PASS limitado a pacote, imports e tipos. **O spike com PostgreSQL e a decisão de integração continuam pendentes.**

## Escopo executado

O coordenador instalou a versão exata em um diretório temporário fora do monorepo, com `--ignore-scripts`. Nenhum manifest ou lockfile do projeto foi alterado por esse preflight. Não houve instância de `PgBoss`, chamada a `start`, `send`, `cancel` ou SQL. O adaptador abaixo foi compilado, sem ser executado contra um banco.

| Verificação | Evidência obtida |
| --- | --- |
| Instalação npm isolada | `pg-boss@12.41.0`, 24 pacotes, exit 0 |
| Pacote instalado | Versão 12.41.0, licença MIT, ESM, engine Node >=22.12.0 |
| Integridade | Valor de `dist.integrity` do registry igual ao `integrity` do lockfile isolado |
| CommonJS | `require('pg-boss').PgBoss` e métodos esperados disponíveis, exit 0 |
| ESM | `import { PgBoss } from 'pg-boss'` disponível, exit 0 |
| TypeScript | Contratos de `SendOptions`, `ConnectionOptions`, `send` e `cancel` compilados, exit 0 |
| Adaptador Prisma 6 por operação | `Prisma.TransactionClient.$queryRawUnsafe` satisfaz o contrato `Db` em compilação; sem execução SQL |
| Audit da árvore isolada | `npm audit --omit=dev --json`: 0 vulnerabilidades reportadas, exit 0 |

Toolchain efetiva: **Node 24.22.3**, **npm 11.19.1**, **TypeScript 5.9.3**, **Prisma e @prisma/client 6.19.2**. TypeScript e Prisma vieram da instalação existente do projeto. O peer `@opentelemetry/api`, declarado como `^1.9.0` pelo pacote, foi resolvido para **1.10.0** no diretório isolado.

O npm emitiu aviso de configuração `http-proxy` desconhecida; os comandos terminaram com sucesso. O audit cobre a árvore isolada e a base de advisories consultada naquele momento, não o monorepo inteiro nem toda vulnerabilidade possível.

## Proveniência e integridade

- [Release oficial 12.41.0](https://github.com/timgit/pg-boss/releases/tag/12.41.0).
- [package.json fixado no tag](https://github.com/timgit/pg-boss/blob/12.41.0/package.json): MIT, Node >=22.12.0, schema interno **48**.
- [Requisitos PostgreSQL](https://pgboss.io/): versão >=13; o gate deste projeto usa Docker PostgreSQL 17.12.
- [GHSA-hv8m-hv26-jwwv](https://github.com/timgit/pg-boss/security/advisories/GHSA-hv8m-hv26-jwwv): corrigido em 12.41.0; afeta >=12.6.0 e <12.41.0 em configurações com papéis distintos e escrita indevida em `bam`.

Metadados obtidos por `npm view pg-boss@12.41.0` e comparados ao lockfile isolado:

```text
dist.integrity = sha512-ZYkxHbBmgMOD7WnTtkJFAQmHJa9B8DPy2zJdLCiiXH1Q0Cw+EdbQcosMzg8ElI+Y4+PAiOFaRvn+6A7YpDD4Cg==
dist.shasum = 6543dc4db2bde07a38650ef790296ddf2a4a7195
dist.tarball = https://registry.npmjs.org/pg-boss/-/pg-boss-12.41.0.tgz
```

## Reprodução isolada, sem conexão

Executar na raiz do checkout com as dependências do projeto já instaladas e o Prisma Client já gerado pelo procedimento de homologação. Os comandos seguintes criam arquivos somente no diretório temporário. Registrar as versões efetivamente usadas pelo Hermes; diferenças de toolchain exigem repetir a verificação.

```bash
export KZN_INT_REPO_DIR="$(git rev-parse --show-toplevel)"
export KZN_INT_PREFLIGHT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/kzn-int-pgboss.XXXXXX")"

node --version
npm --version
node -e 'for (const n of ["typescript", "prisma", "@prisma/client"]) console.log(n, require(n + "/package.json").version)'

npm install --prefix "$KZN_INT_PREFLIGHT_DIR" \
  --save-exact --ignore-scripts pg-boss@12.41.0

cd "$KZN_INT_PREFLIGHT_DIR"
npm view pg-boss@12.41.0 \
  version engines license dist.integrity dist.shasum dist.tarball --json

node -e 'const a = require("node:assert/strict"); const p = require("pg-boss"); a.equal(typeof p.PgBoss, "function"); a.equal(typeof p.PgBoss.prototype.send, "function"); a.equal(typeof p.PgBoss.prototype.cancel, "function"); console.log("PASS CommonJS, sem instância")'

node --input-type=module -e 'import assert from "node:assert/strict"; import { PgBoss } from "pg-boss"; assert.equal(typeof PgBoss, "function"); assert.equal(typeof PgBoss.prototype.send, "function"); assert.equal(typeof PgBoss.prototype.cancel, "function"); console.log("PASS ESM, sem instância")'

node -e 'const a = require("node:assert/strict"); const lock = require("./package-lock.json"); const p = lock.packages["node_modules/pg-boss"]; a.equal(p.version, "12.41.0"); a.equal(p.integrity, "sha512-ZYkxHbBmgMOD7WnTtkJFAQmHJa9B8DPy2zJdLCiiXH1Q0Cw+EdbQcosMzg8ElI+Y4+PAiOFaRvn+6A7YpDD4Cg=="); console.log("PASS integridade declarada")'

npm audit --omit=dev --json > audit.json
node -e 'console.log(require("./audit.json").metadata)'
```

Essas verificações apenas carregam módulos e conferem seus exports. Não criar uma instância ou chamar métodos de fila nesta etapa.

## Fixture de tipos compilada

O [adaptador oficial](https://pgboss.io/api/adapters#prisma) exige Prisma 7 com `adapter-pg`. Esta fixture testa um adaptador local mínimo no Prisma 6 pelo contrato público `Db`, exclusivamente na opção `db` de uma operação. **Não é aprovação de compatibilidade transacional.**

Criar `compatibility.ts` no diretório temporário, com o conteúdo abaixo. A forma original e a forma portável com resolução de tipos pelo checkout foram compiladas com sucesso. Nenhuma função da fixture é invocada.

```ts
import { PgBoss, type Db, type SendOptions, type ConnectionOptions } from 'pg-boss';
import type { Prisma } from '@prisma/client';

export function perOperationPrismaDb(tx: Prisma.TransactionClient): Db {
  return {
    async executeSql(text: string, values: unknown[] = []) {
      const rows = await tx.$queryRawUnsafe<unknown[]>(text, ...values);
      return { rows };
    },
  };
}

export function optionsForTypecheck(tx: Prisma.TransactionClient, dueAt: Date) {
  const db = perOperationPrismaDb(tx);
  const send: SendOptions = {
    id: 'b55738e5-05cf-4d54-8abc-72bc22f952aa',
    db,
    startAfter: dueAt,
    retryLimit: 2,
    retryDelay: 5,
    expireInSeconds: 30,
    retentionSeconds: 120,
    deleteAfterSeconds: 86400,
  };
  const cancel: ConnectionOptions = { db };
  const cancelMethodOptions: NonNullable<Parameters<PgBoss['cancel']>[2]> = cancel;
  return { send, cancelMethodOptions };
}

type SendContract = (name: string, data: object | null, options: SendOptions) => Promise<string | null>;
export function methodSignaturesForTypecheck(boss: PgBoss) {
  const send: SendContract = boss.send.bind(boss);
  const cancel: PgBoss['cancel'] = boss.cancel.bind(boss);
  return { send, cancel };
}
```

O SQL seria gerado pela biblioteca e os valores passados separadamente; o adaptador não deve receber SQL ou identificadores construídos a partir de entrada do cliente. Não usar essa interface como `db` do constructor: o [constructor/supervisor](https://pgboss.io/api/constructor#db) pode emitir comandos múltiplos, incompatíveis com a execução raw do Prisma.

Gerar a configuração de compilação temporária com as variáveis da seção anterior. Assim os tipos Prisma e Node vêm do checkout, sem instalar outra versão do Prisma:

```bash
node <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const repo = process.env.KZN_INT_REPO_DIR;
const dir = process.env.KZN_INT_PREFLIGHT_DIR;
if (!repo || !dir) throw new Error('Defina KZN_INT_REPO_DIR e KZN_INT_PREFLIGHT_DIR');
fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
  compilerOptions: {
    strict: true,
    noEmit: true,
    module: 'commonjs',
    moduleResolution: 'node',
    target: 'ES2021',
    skipLibCheck: true,
    allowSyntheticDefaultImports: true,
    baseUrl: dir,
    paths: { '@prisma/client': [path.join(repo, 'node_modules/@prisma/client')] },
    typeRoots: [path.join(repo, 'node_modules/@types')],
    types: ['node'],
  },
  files: ['compatibility.ts'],
}, null, 2));
NODE

"$KZN_INT_REPO_DIR/node_modules/.bin/tsc" \
  --project "$KZN_INT_PREFLIGHT_DIR/tsconfig.json"
```

Os valores de retry e retenção dessa fixture demonstram tipos aceitos. Eles não constituem configuração homologada nem executam um agendamento.

## Decisões ainda condicionadas ao spike

| Gate | Prova ainda necessária |
| --- | --- |
| Runtime | Node efetivo da implantação >=22.12.0; build Nest e carregamento Jest com a dependência integrada |
| Transação Prisma 6 | Lembrete e job no mesmo commit; nenhum dos dois após rollback; conflito de idempotência, retorno vazio e erro SQL |
| Persistência | Reiniciar processo antes do vencimento e preservar o job, sem reagendar a partir do horário do restart |
| Crash e concorrência | Matar um processo durante o processamento e recuperar em outro; dois workers sem duplicação normal |
| Cancelamento | Retorno, correção e revogação tornam o lembrete inelegível; revalidação do domínio antes de cada tentativa |
| Retry e validade | Falha transitória limitada; `expiresAt` absoluto; ausência de aviso atrasado após reinício ou desconexão |
| Shutdown | Encerramento controlado, liberação de conexões e tratamento de trabalho em andamento |
| Schema e privilégios | Schema próprio versão 48, migration explícita, drift, permissões e rollback revisados |
| Operação | Latência medida, limite de conexões e ponto funcionando com feature desabilitada/fila indisponível |

Executar esses gates apenas em PostgreSQL Docker 17.12 descartável e com transporte simulado. O script inicial `scripts/spike-intervalo-pg-boss.mjs` precisa ser complementado: parar e reabrir instâncias no mesmo processo não prova recuperação de crash.

A proposta de implantação futura é migrar o schema por [CLI/SQL oficial](https://pgboss.io/install) e usar `migrate:false` na aplicação. O schema precisa existir e estar compatível antes da inicialização; revisar os [privilégios de runtime](https://pgboss.io/install#runtime-roles), em especial os de `bam`. Nenhuma alteração de produção foi executada por este preflight.

O Node mínimo declarado no projeto é inferior ao da biblioteca. Um import estático incompatível pode quebrar a API antes da avaliação de uma feature flag. Confirmar o runtime antes de integrar; este relatório não autoriza atualizar a stack de produção.

`expireInSeconds` limita a tentativa ativa, enquanto `retentionSeconds` trata retenção. O worker deve aplicar `expiresAt` absoluto do domínio e TTL restante ao Web Push. Cancelamento não desfaz um aceite externo, e a janela entre aceite e gravação local impede garantir entrega exatamente uma vez. Usar resultado por inscrição, retries limitados e deduplicação visual/transporte conforme o contrato de #140.

Se a transação por operação no Prisma 6 não passar, comparar intenção persistida com reconciliação e [Graphile Worker SQL](https://worker.graphile.org/docs/sql-add-job). A [recuperação OSS do Graphile](https://worker.graphile.org/docs/error-handling) após crash pode reter jobs ativos por pelo menos 4h; avaliar esse custo para avisos de curta validade antes de escolher. Nenhum fallback foi adotado, nenhum motor próprio de filas foi criado e nenhuma dependência de runtime foi adicionada nesta etapa.
