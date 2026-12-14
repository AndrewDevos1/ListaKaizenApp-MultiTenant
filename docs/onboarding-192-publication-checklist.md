# #192 — publicação coordenada (não executar antes dos gates)

Candidata: PR #193. O cadastro real permanece bloqueado enquanto `docs/legal/*-draft.md` contiver `XXXXX`, fatos não confirmados ou textos não aprovados expressamente. `NEXT_PUBLIC_LEGAL_APPROVED` e `LEGAL_DOCUMENTS_APPROVED` são travas técnicas, não aprovação jurídica. A issue #194 (configuração SUPER_ADMIN da identidade jurídica) não integra esta entrega.

## Gates de liberação

1. Proprietário confirma razão social, fantasia, CNPJ, canais funcionais, fluxos de fornecedores e transferências, retenção/descarte, base para atestados e condições contratuais; aprova expressamente **ambos** os textos finais com IDs definitivos. Revisão jurídica recomendada. Substituir `XXXXX` e IDs de minuta; publicar texto integral em `/terms` e `/privacy`, acessível antes do aceite. Revisão independente focal e testes de versão/registro do aceite; nunca habilitar flag com minuta.
2. Congelar SHA do PR, conferir diff, checks realmente exigidos e SHAs de Front/Back ativos. Confirmar autodeploy desligado nos dois serviços, `AUTH_PUBLIC_ORIGIN` HTTPS, endereço público HTTPS da API embutido no build do Front, remetente Resend e chave da outbox por **presença/configuração autorizada** sem revelar valores. Verificar histórico de migrações e backup recente por metadados; recuperabilidade permanece NÃO VERIFICADA (#181). Preservar #181/#182 abertas.
3. Planejar janela breve com cadastro temporariamente indisponível. Web de produção antiga envia quatro campos e Back novo exige telefone/aceite; Front novo também não funciona com Back antigo. Publicar contrato somente de forma coordenada. Não afirmar rollout sem interrupção. Manter cópia dos IDs/SHAs anteriores para reversão; não fazer restore automático nem rollback SQL destrutivo.

## Sequência somente após autorização e gates

1. Integrar PR #193 normalmente à `main` canônica; registrar SHA resultante, não reutilizar SHA da branch como se fosse o merge. Conferir que Railway não publicou automaticamente.
2. Aplicar apenas a migração aditiva `20261213120000_restaurant_onboarding` com `prisma migrate deploy` no banco de produção identificado, pelo pre-deploy Back existente, observando o resultado antes de disponibilizar a API. Nenhum `db push`, `migrate reset` ou seed. Não modificar dados históricos.
3. Publicar Back e Front manualmente no mesmo SHA canônico, mantendo cadastro fechado até ambos saudáveis e com contratos alinhados. A flag `LEGAL_DOCUMENTS_APPROVED` na API deve continuar desligada durante a janela; no Front, `NEXT_PUBLIC_LEGAL_APPROVED` é incorporada no build e só pode ser ativada após os textos finais aprovados e as duas versões conferidas. Confirmar `SUCCESS/RUNNING` e SHAs ativos de cada serviço, `NEXT_PUBLIC_API_URL` HTTPS do build e autodeploy desligado. Não testar com conta real nem enviar e-mail real sem autorização separada.
4. Verificar via HTTPS home, `/register`, `/login`, `/terms`, `/privacy` e rotas existentes; conferir que texto público, versões e links do checkbox coincidem, além de logs sanitizados e migração aplicada. Registrar pendências honestamente. Só então liberar cadastro conforme aprovação do proprietário.
5. Se regressão: interromper novos cadastros, reverter Front/Back de forma **coordenada** para versões registradas e compatíveis com contas não verificadas e outbox pendente; preservar esquema aditivo e dados escritos após corte. Se a revisão anterior não comprovar segurança para contas pós-corte, manter manutenção controlada e reparar, sem restaurar snapshot antigo.

Depois da validação de produção e aceite do proprietário: atualizar evidências no PR, encerrar somente #192, registrar roadmap e checklist de entrada dos primeiros clientes. Não iniciar cobrança, publicidade ou #183.
