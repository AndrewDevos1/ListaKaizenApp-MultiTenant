# Fatos, pendências e bloqueio de publicação — #192

**ID conjunto:** `2026-12-13-draft-1`. Minutas: [Termos](terms-draft.md) · [Privacidade](privacy-draft.md). **Uso interno apenas.** Aprovação de escopo da issue #192 não é aprovação jurídica nem atestado de conformidade. Não publicar, vincular ao cadastro ou coletar aceite desta versão enquanto os gates não forem concluídos. #181/#182 permanecem abertas; não substituir por auditoria ampla nesta rodada.

## Base confirmada para redigir, não para publicar

- [Issue #192](https://github.com/AndrewDevos1/ListaKaizenApp-MultiTenant/issues/192): beta inicialmente gratuito, não perpétuo; confirmação de e-mail; telefone novo cadastro para suporte/atendimento e acompanhamento; perfil complementar pulável; aceite dos Termos e ciência da Política com versões e horário de servidor; nenhum consentimento genérico; marketing e integrações WhatsApp/SMS fora do escopo.
- [Documentação técnica local de cadastro](../public-restaurant-onboarding.md) e `apps/api/prisma/schema.prisma` (somente leitura): usuário, restaurante, outbox de e-mail, atestados e documentos de funcionários constam no produto. Isso não comprova fornecedor, localização, prazo, controle de acesso real ou base legal aplicável.
- [LGPD — Lei 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm): revisar princípios e transparência (arts. 6 e 9), hipóteses de tratamento (arts. 7 e 11), direitos (art. 18), transferência internacional (art. 33), instruções ao operador (art. 39) e segurança (art. 46) conforme cada operação.

## Gate factual — proprietário deve confirmar e registrar evidências

- [ ] Identidade legal do prestador/controlador para tratamentos próprios, dados de identificação que devem constar dos textos e canal público funcional para suporte, privacidade e direitos dos titulares; responsável por monitorar/atender solicitações.
- [ ] Mapa por operação e categoria: quem decide finalidades e meios (restaurante/prestador), bases efetivas de cada tratamento; instrumento de instruções ao operador, limites e acesso de suporte/SUPER_ADMIN; hipótese específica para atestados/dados de saúde (art. 11). Verificar caso a caso documentos carregados.
- [ ] Inventário de fornecedores efetivos de infraestrutura, banco, arquivos, backup e envio de e-mail; papéis, contratos, categorias compartilhadas, acesso administrativo e eventuais suboperadores. Não inferir dados contratuais a partir de nomes de serviços em arquivos do projeto.
- [ ] Localização e fluxos efetivos de dados, backups, logs e e-mail; se houver transferência internacional, identificar países/destinatários e mecanismo válido do art. 33, revisado juridicamente. Não declarar transferência ou ausência dela sem evidência.
- [ ] Retenção efetiva por categoria (inclusive conta excluída, documentos/atestados, registros de aceite, logs e backups), descarte, exportação e fluxo de atendimento a titulares; verificar prazos legais/operacionais com jurídico antes de qualquer promessa.
- [ ] Controles de segurança e resposta a incidentes existentes, sem alegar certificações ou garantias; validar fluxo de acessos sensíveis e instruções ao restaurante. Esclarecer política de encerramento/suspensão, suporte, direitos sobre conteúdo, alterações materiais e eventual transição comercial depois do beta.

## Gate de texto e publicação

- [ ] Proprietário completa fatos, revisa condições comerciais e aprova expressamente **ambos** os textos finais, preferencialmente com orientação jurídica sobre LGPD, papéis, dados sensíveis e obrigações contratuais. Remover pendências internas e linguagem hipotética antes de produzir versão pública separada.
- [ ] Revisar clareza pública: identidade, contato, finalidades/bases efetivas, destinatários, fluxos internacionais se houver, retenção, direitos, suporte e beta. Conferir consistência entre Termos, Política e comportamento real. Registrar nova versão final e histórico imutável das versões anteriores; ID desta minuta não equivale à versão aprovada.
- [ ] Somente depois da aprovação: planejar integração separada Web/API, links acessíveis antes do cadastro, checkbox desmarcado e validação backend; armazenar versões exatas dos dois documentos e horário de servidor no aceite vinculado ao responsável/tenant. Não tratar ciência como consentimento. Definir compatibilidade de versões durante rollout e teste em ambiente descartável; decisão específica antes de merge/deploy. Nenhuma integração, migração ou publicação foi feita por esta entrega documental.
