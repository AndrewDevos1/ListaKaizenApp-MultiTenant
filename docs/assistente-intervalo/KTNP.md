# KTNP — Assistente de Intervalo via Web Push

**Data:** 04/12/2026 · **Programa:** KZN-INT-WEBPUSH-20261204 · **Coordenadora:** #136  
**Base homologada:** `894cf39e6a137baf0c105bde0518522dee695a23` · **Branch:** `feature/assistente-intervalo-webpush`  
**Estado:** autorizado para desenvolvimento isolado; produção, deploy e promoção não autorizados.

## K — Knowledge (conhecimento)

### Problema e objetivo
A pausa do colaborador já é uma batida oficial. O sistema sabe a jornada atribuída, mas a tela não sugere o retorno com base na duração configurada. Oferecer contagem regressiva informativa e lembrete opcional de retorno via Web Push. Não substituir relógio nativo, agenda ou registro manual. A notificação não é garantia de entrega ou de precisão.

### Inventário da base
| Evidência | Reutilização |
|---|---|
| apps/api/src/modules/ponto/ponto.service.ts | PAUSA/RETORNO, data operacional, timestamp servidor, transação e trava por usuário/tenant. |
| apps/api/src/modules/ponto/espelho.service.ts | Atribuição snapshot vigente precede escala legada; exceção prevalece; cálculo do intervalo e carga. |
| apps/api/src/modules/ponto/jornada-modelos.service.ts | Validação e normalização HH:mm, snapshots de dias. |
| apps/api/prisma/schema.prisma | intervaloInicio/intervaloFim nos dias de modelo e atribuição, RegistroPonto e PushSubscription. |
| apps/web/src/app/collaborator/ponto/page.tsx | Relógio absoluto atualizado por Date.now; status/espelho mensal e data operacional. |
| apps/api/src/modules/push/push.service.ts | Envio web-push 3.6.x, VAPID, inscrições, remoção 404/410. |
| apps/web/src/hooks/usePushNotifications.ts | Permissão e inscrição via PushManager. |
| apps/web/public/sw.js / src/components/SwRegister.tsx | Recebe push e abre deep link; SW deliberadamente desativado em dev e localhost. |
| apps/web/src/app/manifest.ts | PWA instalável. |

A auditoria da base encontrou upsert por endpoint sem reconciliação de usuarioId e um hook que considerava a inscrição local suficiente. A entrega incremental de #138 corrige esse fluxo; consultar [CONTRATO-WEB-PUSH.md](./CONTRATO-WEB-PUSH.md) e as evidências da branch. Testes de código não comprovam VAPID, provedor ou dispositivo real.

### Estudo e referências
Ver ADR-001.md. PostgreSQL 17.12 e Prisma 6, Nest 11, Next 15/React 19. Node declarado no monorepo >=18; verificar engine efetiva de produção antes de aprovar nova dependência. Não atualizar stack para acomodar uma fila. Graphile Worker, pg-boss, Nest Schedule e BullMQ foram avaliados documentalmente. pg-boss preferencial condicionado a spike. Nenhum benchmark inventado.

## T — Tasks (tarefas)

| Ordem | Ticket | Dependência | Entrega |
|---|---|---|---|
| 1 | #137 INT-01 | — | Spike OSS/ADR, lockfile e estratégia de transação. |
| 2 | #138 INT-02 | — | Reaproveitar e endurecer Web Push. |
| 3 | #139 INT-03 | — | Duração aditiva da jornada efetiva. |
| 4 | #140 INT-04 | 137,138,139 | Lembrete persistente e worker. |
| 5 | #141 INT-05 | 139,140 | UI completa; fatia visual pode ser antecipada sem fingir push ativo. |
| 6 | #142 INT-06 | 137–141 | Gates integrados, regressão e revisão. |
| 7 | #143 INT-07 | 142 | Candidata e aceite humano único. |

ChatGPT prepara documentação, branch e código independente verificável; Hermes integra/implementa e executa todos os gates, inclusive dependências e Docker; proprietário valida Android/desktop no final. WIP=1 para execução coordenada. Não duplicar tickets existentes #57, #125, #95, #83, #60/#111. Backlog anterior não liberado.

## N — Norms (normas)

- Reutilização acima de novidade. Sem Redis, SaaS de push, novo microserviço, framework de fila próprio, app nativo ou agenda nesta onda.
- Funcionalidade opt-in por pausa. Não pedir permissão automaticamente; respeitar negação e revogação. Sem inscrição válida, contador ainda funciona. Sucesso de batida independente de push.
- Fonte de verdade: usuário e tenant efetivos autenticados; timestamp/ID de PAUSA persistida e jornada efetiva no dia operacional, jamais dados de duração enviados pelo cliente.
- Duração configurada de 15, 30, 60 ou outro valor válido; não fixar 15/30 nem sugerir se não configurada. Exceção que não traz intervalo próprio, escala legada sem campos, folga, ausência ou conflito: tratar duração como indisponível (política conservadora proposta para a candidata; não alterar a apuração existente).
- Retorno previsto = instante confirmado da PAUSA + duração; não usar hora de início planejada quando o funcionário pausou mais cedo/tarde. Virada de dia/mês mantém data operacional. Snapshot do lembrete ao confirmar opt-in; alteração posterior que invalide a pausa cancela/invalida. Antes de agendar, revalidar previsão e pausa; após agendar exibir dueAt persistido.
- RETORNO/SAIDA permanecem manuais. Não bloquear, descontar, arredondar ou registrar ponto por contador. Não automatizar controle disciplinar ou avisar gestor sobre atraso.
- Só o colaborador direto pode ativar lembrete no seu dispositivo; impedir personificação de criar/reassociar push. Preservar funcionalidades existentes de admin e auditoria.
- Não publicar payload com PII, endpoint, chaves VAPID, senha ou token. Validar origem, propriedade e vínculo de inscrição; não permitir SSRF. Tag/topic estável por lembrete; deep link interno.
- Docker PostgreSQL 17.12 exclusivo e dados sintéticos; sem instâncias nativas, Railway ou banco real. Não modificar skills, legacy, branches canônicas, configurações globais ou serviços de outros projetos. Não usar credenciais reais.
- Migrações apenas aditivas após spike; schema de fila separado e versionado, sem drift ou DDL implícito em produção. Flag de habilitação opt-in/configuração desligada por padrão, degradar sem bloquear ponto. Sem segredo no repo. Não promover sem backup/rollback e autorização posterior.

## P — Protocols (protocolos)

### Fluxo e contratos propostos (a implementar após spike)
1. GET status do ponto e espelho da competência operacional já existentes. Campo aditivo `dias[].intervaloPrevistoMinutos: number | null`; sem alterar minutos oficiais. Reutilizar a resolução efetiva para o endpoint do lembrete, sem novo cálculo divergente.
2. Tela Meu ponto, em PAUSA confirmada: mostra duração, contador MM:SS calculado por diferença de instantes e horário de retorno; no fim exibe "Tempo previsto concluído". Exibir data ao cruzar meia-noite. Se previsão ausente, indicar indisponibilidade. Atualizar/reconciliar no foco, reload e retorno de conexão; não usar decremento acumulado. Relógio local informativo; servidor decide.
3. Contrato proposto: GET /v1/collaborator/ponto/intervalo/lembrete (status da pausa corrente); POST idem { pausaId, subscriptionId } para agendar depois do gesto explícito e inscrição reconciliada; DELETE idem com identificador da pausa (cancelamento idempotente). O ID da inscrição vem do status/registro confirmado e deve ser conferido novamente pelo backend contra usuário e tenant. Outro dispositivo não substitui silenciosamente o primeiro: conflito recuperável até cancelamento explícito. Nomes ajustáveis para convenção existente. Respostas com pausaId, duracaoMinutos, dueAt, expiresAt, estado, serverNow; sem retornar chaves/endpoint. Erros claros (sem pausa/sem duração, sem inscrição, já expirado, feature indisponível). Cliente não fornece destinatário, tenant ou prazo.
4. Registro/intenção persistente vinculado a pausaId/usuarioId/restauranteId/subscriptionId (e versão/timestamp da pausa), dueAt, expiresAt, estado, jobId/chave estável, timestamps mínimos. Estados de domínio propostos: PENDENTE, PROCESSANDO, ACEITO_PROVEDOR, CANCELADO, EXPIRADO, FALHOU. Nunca chamar "entregue" o que foi apenas aceito pelo provedor.
5. Agendamento atômico ou reconciliação comprovada de intenção persistida (ADR); job só com IDs, nunca chave/token. Idempotência de cliques/abas/retries; constraints no DB e concorrência segura. Revalidar a pausa atual e original, usuário ativo/aprovado, tenant, flag/módulo, inscrição e prazo imediatamente antes de enviar. Retorno ou correção invalida mesmo se cancelamento da fila falhar. Não manter transação de ponto aberta durante rede externa. Corrida: envio já aceito não pode ser desfeito.
6. Proposta inicial de expiração: até 120s depois do retorno previsto, com TTL limitado ao tempo restante e retry limitado; ajustar em spike sem enfraquecer requisito de não enviar aviso velho. PushService devolve status por inscrição e Retry-After sanitizado; não reenviar inscrições aceitas quando retentar outras; deduplicação best-effort com chave/tag/topic. Se o próximo retry superar expiresAt, expirar. Exatamente uma entrega externa não é garantível; crash entre envio e persistência pode duplicar. Se um push já aceito chegar atrasado ao SW, usar aviso neutro visível compatível com userVisibleOnly, sem texto de intervalo vencido.
7. Mensagem discreta "Seu intervalo previsto terminou. Acesse Meu ponto quando voltar ao trabalho." Deep link /collaborator/ponto; notificação nunca realiza batida. Worker no Nest inicialmente; shutdown limpo, restart, duas réplicas, limites de conexão e retenção auditáveis.

### Gates e aceite
Executar PROTOCOLO-HOMOLOGACAO.md; testes unitários, integração DB limpo, browser, build/typecheck/lint e revisão independente no SHA exato. Relatar PASS/FAIL/BLOCKED/NOT_TESTED; simulação não comprova entrega push real. Preservar backup e aplicação ativa. Uma única validação humana Android/desktop. iOS compatibilidade prevista (Home Screen 16.4+), não testado se aparelho ausente. Após aceite, autorização separada para develop e depois main/produção; avaliar migração da fila, backup, flag/rollback antes de qualquer cutover. Não encerrar issue antes da entrega/aceite.
