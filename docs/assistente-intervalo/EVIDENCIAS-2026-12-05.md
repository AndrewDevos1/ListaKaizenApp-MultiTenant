# Evidências técnicas — #136

SHA candidata: `e464ceab88b4a5708aae13129f08bfda4c313057`.

## PostgreSQL sintético isolado

- Docker PostgreSQL 17.12, banco descartável `kaizen_intervalo_test`, loopback `127.0.0.1:46756`.
- Migrations aplicadas, incluindo intenção persistente e lease.

## Fila e recuperação

Worker compilado real, `pg-boss` 12.41.0, schema isolado e provedor controlado:

- SIGKILL antes do provedor: tentativa 1 assumiu às `00:03:22Z`; processo morreu antes de chamar o provedor.
- Recuperação por heartbeat: tentativa 2 assumiu às `00:04:30Z`; uma chamada ao provedor; job `completed`, `retry_count=1`; lembrete `ACEITO_PROVEDOR`.
- Envio lento de 31 segundos com segundo processo disponível: uma chamada; segundo processo não assumiu; lembrete final `ACEITO_PROVEDOR`.
- O job usa `heartbeatSeconds=10`, `retryLimit=10`, `retryDelay=5`, `expireInSeconds` limitado à validade do lembrete e no máximo 90 segundos.

## Contratos

- Agendamento deriva de `PAUSA.registradoEm + intervalo da jornada`.
- `subscriptionId` é validado como pertencente ao usuário; worker revalida usuário, restaurante, pausa aberta e inscrição antes do envio.
- RETORNO/SAÍDA cancelam lembretes pendentes na transação do ponto. A batida não aguarda rede push.
- Aviso já aceito pelo provedor não pode ser revogado; TTL, `expiresAt` e SW reduzem conteúdo atrasado.

## Gates

- API focal: 17/17 PASS.
- API typecheck/build PASS.
- Web: 105/105 PASS; build PASS.
- Regressão API isolada: 623/625 PASS. Duas falhas históricas de catálogo/fornecedor esperam 403, recebem 401 na autenticação; não alteradas.
- Revisão independente: nenhum bloqueio.

## Backup

Bundle: `/home/andrew_devos/.hermes/cache/backups/assistente-intervalo-89c0dfd.bundle`
SHA-256: `63d896f93926d3812d3aefca1c9ad72eb28daeaedd7f8b044220b7aab3a9da2b`.
