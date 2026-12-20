# Retomada — autenticação e recuperação

O trabalho de autenticação e recuperação permanece na branch `feature/auth-resend-recuperacao` e no PR #176. Este documento preserva apenas instruções de retomada; não comprova homologação atual nem autoriza merge ou implantação.

1. Confira `git status`, o HEAD local/remoto, o estado do PR #176 e seus checks. Consulte `docs/auth-resend-evidence.md` e os comentários atuais antes de prosseguir.
2. Preserve arquivos não rastreados, bancos, volumes, mídias e credenciais locais. `apps/web/.next-homolog/` é saída de build; não versionar. Não execute `git clean` nem reinicie servidores sem identificar seus proprietários.
3. Para alterações novas, rode testes e builds no SHA final; homologue em ambiente isolado. Antes de qualquer integração ou implantação, obtenha autorização específica, confirme autodeploy por serviço, backup/restauração e rollback.

O handoff local original continha detalhes de processos e infraestrutura; permaneceu intacto no worktree, sem publicação.
