# Protocolo de verificação e aceite — INT

## A. Gates do Hermes (antes do proprietário)

| Gate | Casos mínimos e evidência |
|---|---|
| BASE | SHA, AGENTS, Docker exclusivo (Postgres 17.12, loopback, credenciais sintéticas), build/lockfile, comparação limpa com main. |
| JORNADA | 15/30/60, snapshot por vigência, sem previsão/folga/ausência/exceção sem intervalo, inválido, conflito, 23:50→00:20 e competência de origem; apuração preservada. |
| PONTO | PAUSA rejeitada não cria aviso; retorno antecipado/tardio manual; correção/remoção, falha de lembrete não afeta batida; sem mutação automática; 60s servidor. |
| FILA | Reinício antes do prazo, crash em processamento, retry/transitório, cancelamento, duplicidade, dois workers, prazo/TTL, intenção+job atômicos ou reconciliação; DB/estado real. |
| PUSH | Permissão/inscrição, negada/revogada, VAPID ausente, inscrição 404/410, erro temporário, sucesso parcial, prazo expirado, token/endpoint seguro; status aceito vs entregue. |
| TENANT | Dois tenants com usuários distintos, troca A/B mesmo navegador, logout, personificação negada, usuário desativado, endpoint arbitrário/SSRF, dados sem vazamento. |
| UI | Desktop/mobile, claro/escuro, recarga/foco, relógio local adiantado/atrasado, offline, sem duração, estado servidor e cancelamento; acessibilidade. |
| REGRESSÃO | Ponto 2.0, espelho, jornada, RH e notificações de ADMIN/listas; builds API/Web/Shared, lint sem auto-fix fora do escopo, typecheck, unit, integration DB limpo, browser e2e. Baseline 401/403 #135 explícita, não mascarar. |
| RELEASE | Migração em banco novo e cópia sintética restaurada, sem drift, flag off, backup e restore ensaiado, revisão independente SHA final. |

Registrar versões, comandos, fixture, esperado/observado, SHA, artefato, PASS/FAIL/BLOCKED/NOT_TESTED. Testes com mock do serviço externo validam contrato/efeito de fila, não entrega real em dispositivo. Não solicitar aceite por ticket.

## B. Laboratório de push real
O SwRegister desregistra SW em dev e localhost. Preparar build de produção em ambiente privado HTTPS de homologação com certificado confiável pelo Android e desktop, origem Web/API e CORS corretos, VAPID de laboratório e contas fictícias, sem Railway, sem dados reais e sem abrir banco à rede. Se for necessário habilitar SW especificamente no laboratório, usar flag explícita, sem remover a proteção de dev/localhost. Não instalar certificado inseguro nem contornar permissões do navegador. Documentar acesso (ex. rede privada ou solução aprovada); se não houver HTTPS confiável, BLOCKED para push real, não mascarar com Chromium mock.

## C. Única sessão de aceite humano (Andrew)
No SHA final servido, executar:
1. ADMIN configura/atribui jornada fictícia de 15 ou 30 min; outro colaborador com duração diferente. Conferir jornada.
2. COLLABORATOR inicia PAUSA, vê retorno calculado pelo horário real; ativa aviso via botão e confirma permissão.
3. Desktop: minimiza/fecha aba, espera prazo; observa notificação, clica, confirma abertura Meu ponto; retorno manual. Registrar latência e se SO silenciou.
4. Android: acessar HTTPS privado, habilitar notificações, bloquear a tela durante pausa, receber aviso e retornar manualmente.
5. Cancelar antes do prazo (retorno antecipado); não receber notificação antiga. Teste sem permissão/sem previsão: contador ou estado claro, registro de ponto normal.
6. Conferir 2 tenants, segundo perfil não recebe aviso do primeiro; trocar conta no mesmo navegador; tema claro/escuro. Conferir que batidas/espelho não foram alterados pelo lembrete.
7. Aprovar ou registrar falha com print/horário e ID fictício, sem segredo. iPhone opcional; registrar NÃO TESTADO se indisponível.

Hermes entrega credenciais sintéticas por canal local protegido, URL desktop e URL HTTPS Android, manifesto de gates, SHA, backup verificável, aplicação ativa. Não fazer teardown antes da validação. Uma única homologação; qualquer correção posterior revalida só o escopo afetado. Merge develop e produção dependem de autorizações separadas.
