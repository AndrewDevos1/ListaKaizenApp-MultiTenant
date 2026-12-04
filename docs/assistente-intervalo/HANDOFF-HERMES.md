# Handoff — execução autônoma INT

Leia AGENTS.md, KTNP.md, ADR-001.md, PREFLIGHT-PG-BOSS.md, CONTRATO-WEB-PUSH.md, EVIDENCIAS-2026-12-04.md e PROTOCOLO-HOMOLOGACAO.md nesta pasta, bem como #136 e #137–#143 (corpos e comentários). Faça fetch da branch `feature/assistente-intervalo-webpush`, preserve worktrees/serviços já existentes, compare head remoto com base homologada `894cf39e6a137baf0c105bde0518522dee695a23`. Use o checkpoint mais recente registrado na issue: há código incremental posterior a cea1dd4. Não retomar automaticamente #135. Claim WIP=1; reaproveitar cada checkpoint, sem duplicação de código.

1. #137: o preflight de pacote/imports/tipos passou com pg-boss12.41.0/Node 24/Prisma6, sem banco. Executar a prova Docker exclusiva; script inicial em scripts/spike-intervalo-pg-boss.mjs não cobre crash ou atomicidade. Verificar Node efetivo da implantação, Prisma 6 real, transação, rollback, dois processos, expiração, migração e privilégios. ADR conclusivo só após testes, não atualizar stack.
2. #138: reaproveitar correções incrementais de inscrição, identidade, DTO/allowlist, retorno por inscrição, cleanup, SW e testes. Validar concorrência real no PostgreSQL e comportamento no navegador, incluindo Web Locks/Web Crypto e duas abas. Não contornar permissões, nem migrar silenciosamente endpoint entre contas. Status/subscribe retornam ID; #140 deve usá-lo para o dispositivo escolhido.
3. #139: validar a fatia inicial de código de duração prevista e integrar o resolver compartilhado com #140; API aditiva sem tocar apuração.
4. #140: implementar o fluxo persistente, cancelamento/expiração, migrações revisadas e worker após GO do spike; teste com PostgreSQL limpo e transporte mock/real separado.
5. #141: preservar contador existente/inicial e completar opt-in e estado confirmado; reconciliar prazo servidor e UI.
6. #142: todas as validações, revisão independente, correções e novo teste no SHA final.
7. #143: manter runtime ativo e entregar única homologação Android/desktop ao proprietário.

Sem approval intermediário, sem push/merge em main/develop, sem Railway, sem banco real, sem alteração de skills ou instalação de infraestrutura global. Pode publicar código somente na feature autorizada, commits incrementais sem force push, se necessário para handoff; não criar PR de promoção. Se um bloqueio incontornável persistir, registre e execute os itens independentes. Não invente PASS. Registrar cada issue com evidências/checkpoint; não fechar por leitura estática ou antes do aceite.

**Stop condition:** READY_FOR_FINAL_HUMAN_ACCEPTANCE (ou PARTIAL/BLOCKED com evidência) e candidata rodando em Docker, dados sintéticos, URL segura, credenciais, backup, manifesto. Aguarde uma única homologação; nunca desmonte o laboratório antes disso.
