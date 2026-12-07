# Handoff autônomo — Sprint #154
Solicitante e aprovador: @AndrewDevos1. Execução técnica autorizada sem aprovações intermediárias. Este documento é um plano de execução, **não** é relato de entrega.

## Base e branch
Repositório AndrewDevos1/ListaKaizenApp-MultiTenant.
Branch: feature/colaborador-ponto-dashboard-alertas
Base: 71d8c56fbe67da7367e450304cef9533c2e7ee82
Anterior: feature/rh-jornadas-ponto-v2; candidata RH/intervalo foi homologada parcialmente em desktop (notificação real). #136/#144 ainda não aprovadas para promoção. Main/develop permaneciam em 894cf39 no preflight do coordenador. Verificar novamente e preservar.

## Fila e delegação
#155 contrato persistente/dueAt (primeiro; WIP1 integração)
#156 som nativo e botão de teste (paralelo após inventário)
#158 card Meu ponto (paralelo com #156)
#157 banner (depende #155; pode começar apresentação desacoplada em worktree própria)
#159 integração final/revisão/regressão/documentação/HTTPS/backup/aceite.
Ler KTNP e protocolo antes de editar. Atualizar Goal ativo para #154 (não #135), preservando logs das fases anteriores. Delegar read-only reviewer para invariantes de segurança, ações administrativas e corrida de status.
Qualquer alteração que mexa no envio de Web Push deve comprovar non-duplication, cancelamento e expiração. Usar módulos existentes; não substituir pg-boss nem criar Redis/serviço paralelo.

## Autorização e limites
Pode pesquisar, editar, testar, executar Docker PG sintético, gerar migrações aditivas, construir release local e scripts de teste, criar branch/worktree autorizada, publicar commits somente feature, atualizar issues e documentação. Pode rodar agentes especializados em paralelo quando arquivos não conflitarem; WIP=1 na integração. Não alterar skills, memórias, legacy, main/develop, Railway/produção. Sem banco real, sem Funnel, sem operações destrutivas fora do container descartável exclusivo. Preserve o runtime da versão existente para possível rollback e não substitua a rota HTTPS de homologação enquanto proprietário estiver testando sem avisar/validar destino. No final deixar a candidata disponível com HTTPS privado, backend/frontend e backup restaurável.
Não parar após diagnosticar falha corrigível, teste falho, build ou fim de subagente. Prosseguir até revisão sem bloqueios e candidata pronta, ou impedimento exclusivamente humano (ação concreta). Não inventar delivery de som ou Android humano. Salvar checkpoint no Git antes de eventual reboot.

## Saída esperada
READY_FOR_FINAL_HUMAN_ACCEPTANCE com URL HTTPS, SHA remoto e runtime exato, testes/artefatos/revisão, backup hash e protocolo, limites sonoros documentados. Sem merge e sem cutover. O usuário fará homologação desktop/Android antes de liberar promoção.
