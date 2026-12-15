# Política de Privacidade — minuta interna

**ID:** `2026-12-13-draft-1` · **Estado:** minuta interna não aprovada; não publicar, solicitar ciência, integrar, fazer merge ou deploy. A aprovação expressa dos **dois textos finais** pelo proprietário é indispensável. Não é parecer jurídico.

> Identidade do prestador/controlador, contato funcional, fornecedores, fluxos internacionais, prazos de retenção e bases jurídicas específicas precisam de confirmação. Ver [bloqueios de publicação](facts-and-release-gate.md). Este documento não afirma que tais fatos já foram verificados.

## Identificação do prestador — campos de minuta, não publicados

- Razão social: **XXXXX**
- Nome fantasia: **XXXXX**
- CNPJ do prestador: **XXXXX**
- E-mail oficial de suporte: **XXXXX**
- E-mail oficial de privacidade e direitos dos titulares: **XXXXX**

Os marcadores não identificam empresa real nem canais funcionais. São exclusivos desta minuta interna e do laboratório; não podem constar de versão publicada, tela de ciência ou produção. A identidade é da empresa operadora da plataforma, não dos restaurantes clientes. A configuração SUPER_ADMIN da [issue #194](https://github.com/AndrewDevos1/ListaKaizenApp-MultiTenant/issues/194) ficou para fase futura; seu planejamento não supre a validação destes dados nem a aprovação dos documentos.

## 1. Quem decide sobre o tratamento

Para cadastro público, autenticação, verificação de e-mail, atendimento da conta e operação da plataforma, o prestador tende a definir finalidades e meios próprios e, nesse âmbito, atuar como controlador; sua identidade e canal de contato devem ser definidos antes de publicar. Para informações de colaboradores, jornadas, documentos e atestados que o restaurante insere e administra, o restaurante pode atuar como controlador, e o prestador como operador, sujeito às instruções documentadas do restaurante (LGPD art. 39). A qualificação depende dos tratamentos concretos e de contratos, não apenas do nome atribuído neste texto. Se o prestador usar dados para finalidades próprias, deve identificar esse tratamento, a base correspondente e suas responsabilidades. O restaurante deve informar seus colaboradores e encaminhar solicitações relativas aos dados que controla. Solicitações recebidas pelo prestador sobre dados do restaurante exigem triagem e encaminhamento seguro ao controlador, sem impedir deveres legais próprios.

## 2. Dados, finalidades e bases a validar

| Categoria | Finalidade prevista | Enquadramento preliminar para revisão jurídica |
|---|---|---|
| Nome do responsável, e-mail, nome do restaurante, nome de usuário opcional, senha protegida e estado de verificação | Abrir e administrar a conta, autenticar e enviar verificação/recuperação | Execução do contrato ou procedimentos preliminares (art. 7, V), conforme relação efetiva; obrigações legais quando aplicáveis (art. 7, II). Confirmar separação das operações. |
| Telefone informado no cadastro público | Suporte/atendimento e acompanhamento relacionado à conta; não marketing obrigatório | Avaliar necessidade e base: execução do contrato quando indispensável (art. 7, V) ou legítimo interesse após teste de balanceamento (art. 7, IX). Não presumir autorização para WhatsApp, SMS ou publicidade. |
| Perfil complementar do restaurante (tipo, quantidade de funcionários, endereço: CEP, rua, número, complemento, bairro, cidade, UF) | Configurar e administrar o estabelecimento | Execução do serviço (art. 7, V), a confirmar; preenchimento opcional. |
| Identificadores de conta, aceite e versões dos documentos, data/hora de servidor, registros técnicos estritamente necessários | Comprovar relação contratual, proteger acesso, prevenir abuso e apurar incidentes | Execução contratual, obrigação legal ou legítimo interesse (art. 7, II, V ou IX), conforme cada operação; mapear os registros efetivos. |
| Dados de colaboradores, registros de jornada e documentos inseridos pelo restaurante | Gestão da equipe sob decisões do restaurante | Restaurante define base por operação (art. 7); o prestador não transforma o aceite do administrador em consentimento dos colaboradores. |
| Atestados e outros documentos que revelem saúde ou dados sensíveis | Finalidade específica de gestão definida e documentada pelo restaurante | Exigem hipótese própria do art. 11, necessidade, acesso restrito e orientação jurídica; **não** assumir consentimento genérico, legítimo interesse do art. 7, IX, ou acesso irrestrito do suporte. |

A base preliminar não substitui inventário de tratamentos nem avaliação jurídica. Aplicam-se finalidade, adequação, necessidade, transparência, segurança e demais princípios do art. 6. Não recolher CPF, CNPJ ou documentos fiscais no perfil complementar desta rodada. O conteúdo de documentos eventualmente enviados pode conter outras categorias pessoais; apurar a realidade antes da publicação.

## 3. Compartilhamento, suporte e segurança

O código prevê PostgreSQL para o banco e adaptador Resend para e-mails; a existência do adaptador não comprova que o Resend esteja ativo na produção ([schema](../../apps/api/prisma/schema.prisma#L6-L9); [adaptador](../../apps/api/src/modules/email/email.service.ts#L14-L27)). O serviço de documentos de funcionários prevê armazenamento em filesystem privado configurado em Linux, sem comprovação nesta minuta da configuração, persistência ou localização efetiva desses arquivos na produção ([serviço](../../apps/api/src/modules/prontuarios/documentos-funcionario.service.ts#L20-L28)). Consulta operacional somente leitura ao projeto Railway `35ad1036-970e-43dc-82d0-87b3bcb63e5d` confirmou deployments recentes de Front, Back e Postgres e volume do Postgres em `us-west2`, com uma réplica por serviço e volume em `/var/lib/postgresql/data`; há backups agendados, mas a recuperação permanece NÃO VERIFICADA ([fatos e bloqueios](facts-and-release-gate.md)). Isso não localiza todos os dados, backups, logs, documentos ou e-mails nem determina por si só transferência internacional. Confirmar inventário e configuração efetiva antes da publicação. O código oferece acesso SUPER_ADMIN a operações de restaurante; limitar o acesso operacional à necessidade de atendimento e gestão, com restrições adicionais e trilhas para documentos sensíveis a confirmar ([controller](../../apps/api/src/modules/restaurantes/restaurantes.controller.ts#L98-L106)). A lei exige medidas técnicas e administrativas aptas a proteger dados pessoais (art. 46); esta minuta não declara certificação, criptografia específica, inviolabilidade ou ausência de incidentes.

Se houver transferência internacional, mapear dados, destino, fornecedor e mecanismo juridicamente aplicável do art. 33 antes de descrevê-la ou executá-la sem salvaguarda adequada. Não afirmar que a transferência ocorre ou que não ocorre sem comprovação.

## 4. Conservação e direitos

Dados devem permanecer apenas pelo período necessário à finalidade e obrigações pertinentes; proprietário deve confirmar períodos reais por categoria, inclusive contas encerradas, registros de aceite, backups, e-mail, logs, documentos e atestados. Não há prazo de exclusão ou resposta prometido nesta minuta. Titulares podem solicitar, conforme art. 18 e limites legais: confirmação e acesso, correção, anonimização/bloqueio/eliminação quando cabíveis, portabilidade nos termos da regulamentação, informação sobre compartilhamento, oposição e revisão das hipóteses de consentimento quando houver. A identidade do solicitante precisa ser verificada com segurança. Para dados controlados pelo restaurante, coordenar o atendimento com ele; para operações próprias do prestador, responder pelo canal a definir. Não prometer eliminação incompatível com obrigação legal ou exercício regular de direitos.

## 5. Aceite e alterações

O aceite explícito dos [Termos](terms-draft.md) e a ciência desta política no cadastro não são consentimento geral para tratamento de dados pessoais ou sensíveis. Finalidades que exijam consentimento específico devem ter solicitação separada, livre, informada e registrável; marketing está fora desta rodada. Alterações relevantes demandam revisão, nova identificação de versão e comunicação apropriada antes do uso de texto aprovado.

**Fontes oficiais para revisão:** [LGPD — Lei 13.709/2018, arts. 6, 7, 9, 11, 18, 33, 39 e 46](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm); [ANPD — guia de agentes de tratamento, v. 2.0 (orientação não vinculante)](https://www.gov.br/anpd/pt-br/documentos-e-publicacoes/Segunda_Versao_do_Guia_de_Agentes_de_Tratamento_retificada.pdf/@@display-file/file); [ANPD — Resolução CD/ANPD 19/2024, transferência internacional](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024). Fontes não comprovam configuração real nem conformidade. Decisões do proprietário: [lista única](facts-and-release-gate.md#decisões-indispensáveis-do-proprietário).
