# #247 — base de autorização (etapa 01)

## Contrato

Catálogo estável em `ACTIONS` (`authorization.service.ts`): `PONTO_ESPELHO_LER`, `PONTO_ESPELHO_EQUIPE_LER`, `PONTO_REGISTRAR`, `DOCUMENTOS_LER`, `DOCUMENTOS_GERIR`, `EPI_LER`, `EPI_GERIR`, `ALMOXARIFADO_LER`, `ALMOXARIFADO_GERIR`, `EQUIPE_LER`, `EQUIPE_GERIR`, `CONVITES_GERIR`, `FORNECEDOR_LER`. Sufixo `LER` = leitura; `GERIR`/`REGISTRAR` = operação/administração. **Só** `PONTO_ESPELHO_LER` está ativada no resolver canônico; demais entradas são reservas fechadas, não autorização de API. Rotas sem `@RequireAction` continuam exclusivamente sob seus guardas e verificações existentes. Nunca instalar `AuthorizationGuard` globalmente nem converter o catálogo em menu de acesso.

| Perfil-base | Teto ativado no resolver | Escopo implícito | Escopo adicional |
|---|---|---|---|
| COLLABORATOR | PONTO_ESPELHO_LER | próprio | nenhum |
| ADMIN | PONTO_ESPELHO_LER | próprio | selecionados, setores, todos; somente concessão explícita |
| SUPER_ADMIN | nenhum | nenhum | nenhum; outras rotas continuam legado |
| CONTADOR | nenhum | nenhum | nenhum; vínculo `ContadorRestaurante`/`ContadorFuncionario` e `ContadorPermissao` existentes continuam autoridade dos endpoints atuais |
| SUPPLIER | nenhum | nenhum | nenhum; `FornecedorAcesso` continua autoridade dos endpoints atuais |

Piloto HTTP: `GET /v1/collaborator/espelho-ponto` mantém AuthGuard → RolesGuard → TenantGuard → ModuloGuard, adiciona guard canônico. Sempre consulta a identidade efetiva própria, inclusive em personificação; IDs de usuário de query/rota são recusados. A autorização atual do espelho administrativo não foi alterada; concessão não abre aquela rota. Cargo/rótulo nunca substitui `Usuario.role` carregado do banco. `Usuario.ativo`, `aprovado`, restaurante ativo, tenant e `moduloPonto` são rechecados. JWT/sessão/revogação continuam validados em `JwtStrategy`. `area` vem do vínculo persistido, nunca de parâmetros. Filtros, exportações e consultas administrativas não consomem concessões nesta etapa.

Concessões em `autorizacao_concessoes`: tenant, principal, ação textual, escopo, alvo opcional, revogação. União somente entre concessões **ativas da mesma ação, tenant e principal**; interseção com teto de perfil, estado, módulo e tenant sempre prevalece. `PROPRIO` é comparação de IDs; `FUNCIONARIO` lista estática (novos usuários excluídos); `SETOR` inclui membros atuais/futuros do setor escolhido (dinâmico); `TODOS` inclui funcionários atuais/futuros do restaurante (dinâmico). `VINCULO_EXTERNO` reservado, fechado. Uma linha revogada não nega outra concessão ativa; para bloquear tudo, revogar todas as linhas relevantes. Não existe endpoint de concessão; escrita apenas via futura etapa com autenticação, auditoria e validação de IDs/tenant/limites. O banco restringe forma de escopo/alvo; verificações de vínculo dos alvos e escopos externos devem preceder qualquer futura escrita.

Migração aditiva cria tabela/enum/índices (incluindo índice único redundante em `usuarios(id,restaurante_id)` para FK composta) sem `INSERT`/`UPDATE`/`DELETE` nem alteração de roles ou vínculos. A FK impede principal de outro restaurante; mudança posterior de tenant de um principal com concessões exige revogá-las antes. Rollback antes de concessões: remover tabela, depois enum; **não** executar rollback se houver concessões úteis. Requer testes de upgrade/instalação limpa em PostgreSQL descartável com fixtures existentes antes da integração; unitários não provam migração real. Estratégia etapa 4: `ContadorPermissao` atual é por restaurante; manter contrato antigo até separar por `ContadorFuncionario`/pessoa e testar leitura por vínculo, sem conceder EPI/almoxarifado não habilitados pelo sistema. Demais ações/portais exigem mapeamento de filtros/IDs, auditoria, rotas negativas e compatibilidade antes de ativação.

## Inventário de superfícies

Ponto: `ponto`, `espelho`, `folgas`, `banco-horas`, `escala`, `jornada-modelos`, `jornada-excecoes`, `ponto-correcoes`; documentos/RH: `documentos-funcionarios`; EPI/almoxarifado: `epi`, `almoxarifado`; equipe/convites: `usuarios`, `convites`; fornecedor: `supplier-portal` e `fornecedor`. As proteções por RolesGuard/TenantGuard/ModuloGuard e verificações em serviços permanecem autoridade de cada rota fora do piloto. Inventário de rotas detalhado e ativação por ação pertencem às etapas seguintes; não presumir que o catálogo cobre todos os métodos atuais.
