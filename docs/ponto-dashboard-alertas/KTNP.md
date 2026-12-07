# KTNP — Card Meu ponto, alerta visual e som nativo
**Programa:** #154 · **Data da decisão:** 07/12/2026 · **Autorização:** @AndrewDevos1 aprovou a proposta inteira e autorizou execução técnica autônoma; exige homologação humana antes do cutover.
**Base funcional:** 71d8c56fbe67da7367e450304cef9533c2e7ee82 (branch feature/rh-jornadas-ponto-v2); nova branch feature/colaborador-ponto-dashboard-alertas.
**Produto:** ListaKaizenApp-MultiTenant, colaborador; não recriar o motor de ponto nem a fila do Assistente de Intervalo.

## K — Contexto e evidências
Usuário confirmou notificação Windows/Chrome real 'Intervalo concluído' durante teste; modo Não incomodar do SO estava ativado. Não foi comprovada reprodução sonora. Dashboard atual em apps/web/src/app/collaborator/dashboard/page.tsx apresenta widget grande de listas, notificações gerais, instalar app e links. Não exibe relógio de ponto. /collaborator/ponto tem relógio, estado/tempo realizado, PAUSA e ativação de lembrete; contador usa referência de jornada, enquanto o agendamento Web Push pode usar duração escolhida. Hook de push está em apps/web/src/hooks/usePushNotifications.ts; SW em apps/web/public/sw.js chama showNotification sem silent:true, com vibrate e renotify:false; som depende do OS/canal/volume/DND e suporte. Layout de todas rotas colaborador apps/web/src/app/collaborator/layout.tsx permite aviso transversal. API agenda lembrete por PAUSA real + duração validada e guarda dueAt/status, mas a UI local não recupera sistematicamente o lembrete após reload/rota.

## T — Decisão e escopo aprovado
1. UX-01 #155: contrato seguro de leitura por conta/tenant/dispositivo e estado persistente da PAUSA/lembrete; contagem de tempo escolhido quando agendado, referência administrativa separada.
2. UX-02 #156: solicitar som padrão nativo (silent:false com compatibilidade) e botão 'Testar notificação' que não registra ponto nem cria job de intervalo; explicar que som/vibração dependem do aparelho.
3. UX-03 #157: aviso global de fim do período escolhido no dashboard e demais telas do colaborador, pulsação breve, acessibilidade e reduced motion; 'Entendi' recolhe somente o alerta, 'Registrar retorno' exige confirmação do servidor.
4. UX-04 #158: card Meu ponto prioritário no dashboard, com estado/relógio/tempo/ação única válida, link para detalhes, responsivo e sem substituir as listas.
5. UX-05 #159: integração, E2E com browser real, review independente, regressão, backup/restauração e HTTPS candidato. Aprovado pelo proprietário: sem cutover antes do aceite explícito.

## N — Normas e invariantes
- Som do navegador é best-effort, sem toque customizado ou reprodução automática; respeitar Não incomodar, canais e volume. `silent:false` pede não silenciar, não garante áudio.
- O estado de push ACEITO_PROVEDOR não comprova entrega no dispositivo; não prometer alarme de horário exato, mesmo com SW.
- O alerta visual depende de `dueAt` confirmado e PAUSA ainda ativa; nenhum alerta por previsão de jornada sem opt-in. Sem vazamento entre tenants/contas, sem aviso tardio/cancelado. 'Entendi' não bate ponto nem cancela a pausa.
- Card só oferece transições autorizadas pelo backend. Manter antirrajada, confirmação de SAÍDA, tentativas idempotentes, motivo/autoria das correções, e fluxo de RETORNO. Não criar segundo motor de status.
- Sem jornada, ponto livre continua funcional, sem intervalo previsto e sem inventar hora futura; com jornada fixa/flexível separar referência administrativa do horário escolhido de lembrete.
- Sem loop de piscadas, flash, autoplay, bloqueio de tela ou modal obrigatório; movimento reduzido e foco/ARIA válidos. Exibir estado após recarga e perda de rede com mensagem honesta.
- Preservar estrutura MultiTenant, auth/RBAC, PWA e inscrição do aparelho. Não alterar skills, memórias, legacy, main, develop, Railway, produção ou dados reais. Nenhum Funnel.
- Modalidades futuras de segundo turno (#98), folha e política contratual não são escopo.

## P — Execução técnica
Ler AGENTS.md, issues #154–#159 e este KTNP; utilizar worktree própria da branch. Analisar fontes atuais antes de editar; usar TDD/integração e arquitetura mínima, sem stack upgrade e sem novos serviços desnecessários. PostgreSQL Docker 17.12 sintético exclusivo, portas livres, artefatos Next separados e Tailscale Serve tailnet-only. Preservar versão anterior operando; trocar alvo privado somente após validação sem interromper homologações paralelas. Backup verificável antes de migrations, restauro isolado.
Começar por UX-01; UX-02 e UX-04 podem ser delegadas independentemente; UX-03 depende do contrato UX-01. Integrar com WIP 1, publicar somente nesta branch. Não exigir homologação parcial. Conclusão requer revisão independente e protocolo em PROTOCOLO-HOMOLOGACAO.md com SHA, logs e resultados. Entregar uma candidata para aprovação do proprietário **antes** de autorizar merge/cutover.
