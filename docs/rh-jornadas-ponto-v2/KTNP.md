# KTNP — Gestor de Jornadas e Ponto 2.0
**Programa:** #144 · **Decisão e autorização:** @AndrewDevos1, 06/12/2026 · **Estado:** execução autorizada; aceite pendente.
**Base:** candidata #136, 722b8158e1645907dddc8663d899a37e4886aeff, não homologada. Preservar branch original. main/develop verificados em 894cf39e6a137baf0c105bde0518522dee695a23 na abertura. Não promover nenhuma candidata sem aceite.

## K — Knowledge
O proprietário, em homologação como admin demo, relatou que não consegue criar uma jornada funcional. Screenshot mostrou Modelos de jornada com entrada/saída, intervalo início/fim, seleção de dias, formulário separado de atribuição; relatou também Exceção diária e Nova escala de trabalho na mesma tela. Causa técnica ainda não comprovada. Não interpretar relato de UX como evidência de erro HTTP/DB específico.
Inspeção estática no SHA base:
- apps/web/src/app/admin/ponto/page.tsx (403 linhas): concentra espelho, correções, modelos, atribuições, exceções, escala individual e banco de horas; estados compartilhados entre formulários.
- apps/api/src/modules/ponto/jornada-modelos.service.ts: vigência inicial atualmente precisa ser futura; snapshots de dias; sobreposição rejeitada; versionamento de modelo.
- apps/api/src/modules/ponto/espelho.service.ts: modelo vigente prevalece sobre escala legada; ausência de referência vira 0 previsto, com risco de saldo fictício; exceção substitui dia sem transportar campos de intervalo.
- apps/api/src/modules/ponto/intervalo-previsto.ts e intervalo-lembrete.service.ts: intervalo deriva dos horários planejados e lembrete da PAUSA real confirmada. Não exige pausa no horário previsto.
- apps/web/src/app/admin/calendario-equipe/page.tsx: calendário já existente, atualmente consulta. Reutilizar, não duplicar.
- #136 possui Web Push, fila pg-boss, lease/retry/heartbeat, consentimento por dispositivo e cancelamento; evidências técnicas parciais anteriores não equivalem a aceite humano. Não perder segurança nem refazer subsistemas sem necessidade.
- Histórico relacionado: #125 modelos, #126 calendário, #95 exceções, #93/#94 espelho/correção, #96 saldo contratual. #98 múltiplos turnos permanece fora.

## T — Tasks
Fila: #150 diagnóstico e arquitetura → #145 contrato → #149 modalidades de intervalo → #151 gestor unificado → #146/#147 orientação → #152 alterações pontuais → #153 espelho/banco → #148 regressão e candidata. Dependências podem permitir trabalho paralelo isolado, integração WIP=1. Não repetir tarefas existentes nem exigir aceite intermediário.
Entrega: uma candidata cumulativa #136+#144, com documentação, SHA e runtime isolado, pronta para única validação humana.

## N — Norms (produto)
- Jornada livre = ausência de referência atribuída, não dispensa de obrigações trabalhistas. Ponto registra eventos efetivos; não bloquear por falta de configuração, nem inventar faltas, atrasos, carga contratual ou crédito. Distinguir folga planejada de ausência de referência e erro de consulta.
- Jornada atribuída = um modelo vigente por data operacional, snapshots/versionamento, sem sobreposição, histórico e mudanças futuras preservados. Atribuir modelo criado é ação distinta; pode criar sem atribuir.
- Interface: hub Ponto e jornadas (Visão geral, Jornadas e atribuições, Espelho, Banco de horas), calendário existente vinculado. Preservar entrada /admin/ponto. Exceções por pessoa/data no calendário. Escala individual legada não é fluxo principal; preservar leitura, vigência e ações ainda necessárias até paridade. Não eliminar dados.
- Intervalos: sem previsão, horário planejado, faixa flexível min/max. Referência flexível explícita do administrador dentro da faixa, sem default oculto, para previsão de carga e sugestão de lembrete; colaborador pode escolher duração do aviso dentro dos limites ao ativar. Uma pausa, um lembrete voluntário no aparelho selecionado. Não enviar automaticamente no mínimo/máximo. Servidor calcula prazo da PAUSA real, não da ativação. Retorno sempre manual; batidas reais, nenhuma alteração automática da apuração.
- Vigência hoje: alteração conservadora autorizada para avaliação/implementação se ausência de batidas/ciclo aberto afetado, sem sobreposição, transacional e auditada; passado proibido. Se inseguro, recusar com explicação/alternativa futura. Sem retroatividade silenciosa.
- Exceção por data: horário diferente/folga; preservar intervalo original se compatível ou configurar um específico; não editar outras datas nem batidas.
- Banco: sem referência, comparação não apurável; horas realizadas e lançamentos auditados continuam visíveis. Não inferir conformidade legal nem criar folha/política contratual nova. Duração de referência planejada não substitui tempo real.
- Gestor/admin entende estados (livre, vigente, futura, sem intervalo, conflito, consulta indisponível); avisos não punitivos, sem bloquear login/ponto.
- Fora de escopo: múltiplos ciclos (#98), folha, autossaída, exposição pública, alterações de stack sem necessidade.

## P — Protocols
Ler AGENTS.md e docs existentes. Worktree exclusiva, WIP=1 integração, Docker PostgreSQL 17.12 sintético e portas separadas. Backup verificável antes de mudanças; não interromper serviços existentes. Testar migrations aditivas e restore. Sem PostgreSQL nativo, dados reais, alterações skills/legacy, main/develop, Railway ou promoção. Não realizar operação destrutiva sem autorização específica. Chaves VAPID e credenciais sintéticas fora do Git/logs. Usar Tailscale Serve privado existente, sem Funnel; preservar candidata anterior antes de qualquer troca de porta/alvo.
Gates técnicos e roteiro: PROTOCOLO-HOMOLOGACAO.md. Ordem de execução: HANDOFF-HERMES.md.
Autorizações: leitura/investigação, agentes, implementação, correções, migrations no laboratório exclusivo, testes, builds, reinício de serviços próprios, commits/push na feature, documentação e issues. Não há autorização de merge/deploy. Corrigir e repetir até aprovação de revisão independente. Parar somente para aceite final ou impedimento exclusivamente humano incontornável. Não confundir autorização técnica com aprovação de resultado.

## Evidências da implementação
- Gestor administrativo reorganizado em Visão geral, Jornadas e atribuições, Espelho e Banco; criação legada removida do fluxo principal, com histórico preservado.
- Modalidades `SEM_INTERVALO`, `HORARIO_PLANEJADO` e `DURACAO_FLEXIVEL` persistidas por migration aditiva; snapshots de atribuição e exceção transportam os campos.
- Vigência no dia atual aceita somente sem batidas, sob o mesmo advisory lock `(usuarioId, restauranteId)` usado por ponto, modelos, escalas legadas e exceções.
- Espelho usa `null` para ausência de referência; folga planejada continua zero. API e UI exibem `Sem referência`/`Não apurável`, sem crédito fictício.
- Calendário tornou-se entrada primária de alteração pontual e valida intervalo planejado/flexível; campos contraditórios, horários fora da jornada e datas civis impossíveis são recusados.
- Cobertura administrativa resolve o dia efetivo consultado, não qualquer dia do modelo, mantendo jornada livre como estado legítimo.
- PostgreSQL Docker `postgres:17.12`, loopback `127.0.0.1:46757`, dois bancos sintéticos; 58 migrations aplicadas e `migrate status` atualizado.
- Regressão final: Web 111/111 PASS; API 645/651 PASS. As seis falhas restantes reproduzem baseline fora de RH: expectativas 403 versus 401 em catálogo/fornecedores e convites de fornecedor já consumidos por fixture compartilhada. Nenhuma proteção foi afrouxada.
- Builds API/shared/Web e `git diff --check` PASS. Revisão independente final: aprovada, zero bloqueios.
- Limite ainda pendente para entrega: fluxo autenticado completo no navegador e Web Push real exigem runtime final com credenciais sintéticas preenchidas pelo cofre/navegador e HTTPS apontado para a nova candidata; não substituir por HTTP 200.
