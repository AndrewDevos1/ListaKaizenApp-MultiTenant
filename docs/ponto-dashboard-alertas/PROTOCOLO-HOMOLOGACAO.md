# Protocolo de integração e aceite — #154

## A. Gates técnicos obrigatórios (Hermes)
- [ ] Confirmar Git SHA base/feature, status/worktree, AGENTS.md, backup e isolamento Docker PostgreSQL 17.12. Não alterar runtime anterior inadvertidamente.
- [ ] UX-01: contrato GET autenticado do lembrete da PAUSA atual com dueAt/status; verificar dono/tenant/inscrição; revalidação no retorno, remoção/correção, cancelamento, logout, troca de conta, atraso de resposta e expiração; sem dados de usuário alheio.
- [ ] Cenário de consistência: referência administrativa 30 min, aviso voluntário 15 min, timestamp de PAUSA às 12:00. Card, contador e aviso correspondem a 12:15; referência continua identificada como 30 min. Recarregar a página 3 vezes, fechar/reabrir e alternar de rota: não criar novos jobs nem perder estado.
- [ ] UX-02: SW e botão de teste mostram aviso *Teste de notificação* no aparelho inscrito, sem registrar batida ou agendar lembrete real. silent:false quando compatível, vibrate best-effort, permissões negadas, ausência de SW/VAPID, navegador não suportado, OS DND/volume reconhecidos como limites. Provedor aceite ≠ entrega/áudio.
- [ ] UX-03: atingir dueAt com PAUSA aberta mostra banner no Dashboard, Meu ponto e Listas; efeito breve sem piscar continuamente e versão estática em prefers-reduced-motion. Entendi recolhe, Retornar exige backend e só desaparece após confirmação; duplo clique, erro 401/403/timeout, navegação concorrente.
- [ ] UX-04: status ENTRADA→PAUSA→RETORNO→SAÍDA e jornada livre; card exibe ação única válida. Botão de saída confirma; antirrajada 60s, offline, permissão, jornada encerrada, módulo Ponto desligado, erro de API, no-tenant; preservar dashboard de listas, mobile e desktop.
- [ ] Regressão de Ponto 2.0, espelho e banco de horas, jornada fixa/flexível/noturna, admin criando/atribuindo vigente, Web Push, fila persistente, cancelamento RETORNO/SAÍDA e segurança de inscrição. Testar dois tenants, dois navegadores/dispositivos e troca de conta com dados sintéticos.
- [ ] Unit + integration Docker + E2E autenticado Playwright/Chromium com UI renderizada de verdade; build shared/API/web, lint/typecheck, review independente do SHA final. Não aceitar somente HTTP 200 ou mocks.
- [ ] Verificar Web Push fechado/segundo plano usando HTTPS e navegador real (Android físico por humano). Se SO bloquear áudio, registrar limitação e caminho de teste, não afirmar PASS sonoro.
- [ ] Backup Git/dump com checksums e restauração em DB sintético separado; migração aditiva se necessária; sem segredos em diff.
- [ ] Candidata privada HTTPS via Tailscale Serve e localhost, URL de login/dashboard/ponto, API docs, usuário sintético seguro, runtime vivo, SHA exato da compilação, issues/evidências atualizadas. Sem main/develop/Railway e sem Funnel.

## B. Uma única homologação pelo proprietário
1. Desktop: entrar com colaborador sintético, abrir Dashboard, conferir Card Meu ponto e botão; registrar ENTRADA, aguardar antirrajada, registrar PAUSA.
2. Conferir jornada atribuída: referência administrativa (ex. 30) versus lembrete escolhido (ex. 15). Escolher e ativar. Navegar para Listas/voltar, recarregar; contador mantém 15 e expira no dueAt correto.
3. Observar banner na tela quando o prazo termina, com animação suave; clicar Entendi e conferir que a pausa continua aberta. Em outro teste, clicar Registrar retorno e confirmar batida única, sem retorno automático.
4. Clicar Testar notificação e verificar pop-up e som do SO, sabendo que DND/canal/volume podem suprimir o som.
5. Android com Tailscale: confirmar card responsivo, Web Push com tela bloqueada, som/vibração se habilitados pelo aparelho, e abertura do Meu ponto. Um teste separado de retorno precoce não deve exibir alerta tardio.
6. Conta com jornada livre, troca de usuário/tenant, dashboard de listas preservado, histórico e banco sem saldo fictício.
7. Aprovar ou registrar defeito com screenshot/horário e conta sintética (sem segredos). iPhone opcional; marcar NOT_TESTED se não usado.

## C. Promoção / cutover
Após READY_FOR_FINAL_HUMAN_ACCEPTANCE e aceite humano explícito, solicitar autorização separada para integração na develop, na main e deploy/cutover Railway. Não promover automaticamente. Se falhar na homologação, preservar candidato, corrigir, revisar e revalidar o delta antes de reapresentar.
