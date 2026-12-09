# Handoff — execução autônoma #162
Autorização do proprietário de 09/12/2026: implementar, testar, revisar, documentar e publicar candidata de homologação. NÃO autoriza promoção develop/main ou cutover Railway.
Repositório AndrewDevos1/ListaKaizenApp-MultiTenant
Branch feature/listas-catalogo-unificado
Base 7ce68cf52deb5b2f51526ecb6a2ab685745b2f14

## Sequência
Ler AGENTS.md, KTNP.md, PROTOCOLO-HOMOLOGACAO.md e #162–#168. Preservar alterações e ambientes existentes; criar worktree isolada, usar Docker PostgreSQL sintético exclusivo. Fazer backup inicial e checkpoints remotos só na feature.
- CAT-01 #163 reproduzir e mapear.
- CAT-02 #164 busca/API e CAT-03 #165 vínculo por ID podem ser delegadas em paralelo após contrato/arquivos alinhados.
- CAT-04 #166 seletor reutilizável e Lista Mãe; CAT-05 #167 Nova Lista com mesma seleção.
- CAT-06 #168 integração WIP=1, QA independente, correção de achados, regressão, backup/restauração e candidata.
Não esperar aprovação intermediária, nem parar ao término de um subagente. Se falhar teste, investigar e corrigir dentro do escopo. Se bloqueio real fora de autorização, registrar ação concreta requerida. #161 permanece backlog sem execução. Não editar legacy, skills ou memórias, nem main/develop/railway, Railway, produção, dados reais. Não criar cotação fictícia, alterar preço/histórico ou selecionar item por nome ambíguo.

## Entrega
READY_FOR_FINAL_HUMAN_ACCEPTANCE somente se candidata funcional e disponível: SHA remoto/servido, URLs privadas, credenciais sintéticas por canal seguro, resultados API/Web/PG/E2E, evidências do browser, revisão independente, backup/checksum/restore, riscos residuais e roteiro único. Manter ambiente de teste vivo para o proprietário validar; não fechar tickets antes do aceite. Não executar merge/cutover antes de autorização explícita separada. O planejamento e as issues não equivalem a código implementado.
