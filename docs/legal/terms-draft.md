# Termos de Uso — minuta interna

**ID:** `2026-12-13-draft-1` · **Estado:** minuta interna não aprovada; não publicar, solicitar aceite, integrar, fazer merge ou deploy. A aprovação expressa dos **dois textos finais** pelo proprietário é condição indispensável. Não é parecer jurídico.

> Antes de publicar: identificar o prestador e seu canal funcional, confirmar as condições operacionais e comerciais e obter aprovação expressa dos textos finais pelo proprietário, preferencialmente após revisão jurídica. Ver [pendências e bloqueios](facts-and-release-gate.md). Este texto não é versão vigente.

## Identificação do prestador — campos de minuta, não publicados

- Razão social: **XXXXX**
- Nome fantasia: **XXXXX**
- CNPJ do prestador: **XXXXX**
- E-mail oficial de suporte: **XXXXX**
- E-mail oficial de privacidade e direitos dos titulares: **XXXXX**

Os marcadores não identificam empresa real nem canais funcionais. São exclusivos desta minuta interna e do laboratório; não podem constar de versão publicada, tela de aceite ou produção. A identidade é da empresa operadora da plataforma, não dos restaurantes clientes. A configuração SUPER_ADMIN da [issue #194](https://github.com/AndrewDevos1/ListaKaizenApp-MultiTenant/issues/194) ficou para fase futura; seu planejamento não supre a validação destes dados nem a aprovação dos documentos.

## 1. Serviço e acesso

Gestão Kaizen é uma aplicação para gestão de restaurantes. O responsável pelo estabelecimento pode abrir uma conta pública, informar dados de acesso e confirmar o e-mail antes de entrar. O cadastro por convite e as permissões dos usuários do restaurante seguem caminhos próprios. Quem administra o restaurante gerencia acessos e os dados inseridos por sua equipe, respeitando as permissões da aplicação e a legislação aplicável. A conta de um restaurante não autoriza acesso a dados de outro.

No cadastro público são solicitados nome do responsável, nome do restaurante, e-mail, telefone de contato com DDD/código do país e senha; o nome de usuário é opcional. O telefone é usado para suporte/atendimento e acompanhamento da conta, não para marketing obrigatório. A indicação de número não comprova titularidade nem a existência de conta WhatsApp. A confirmação de senha na interface não integra o registro persistido. Após a confirmação do e-mail, o perfil complementar do restaurante pode ser preenchido parcialmente, adiado e editado depois; não condiciona o acesso ao painel.

## 2. Compromissos de uso

O responsável deve fornecer dados de cadastro corretos, manter suas credenciais em sigilo e administrar os acessos que concede à equipe. Cada usuário deve usar apenas sua própria conta e respeitar as permissões concedidas. O restaurante deve ter fundamento para inserir dados de colaboradores, documentos e atestados e informar seus titulares quando necessário; não deve inserir conteúdo alheio à finalidade do serviço. Dados de saúde em atestados exigem cuidado especial: não devem ser tratados como simples dados cadastrais. O prestador deve limitar o acesso operacional e o suporte ao necessário, conforme as responsabilidades definidas na Política de Privacidade e os ajustes jurídicos pendentes.

## 3. Beta e mudanças

O uso durante o beta é gratuito; isto **não** promete gratuidade permanente. Não há, nesta minuta, preço, período garantido, plano pago, cobrança automática ou regra de migração comercial. Qualquer proposta futura de cobrança ou alteração material das condições deve ser comunicada e submetida à decisão apropriada antes de produzir efeitos, com a versão aplicável identificada. Não pressupor continuidade ou suspensão automática por mero fim do beta sem política aprovada.

## 4. Privacidade, suporte e encerramento

A [minuta da Política de Privacidade](privacy-draft.md) descreve categorias de dados, finalidades, possíveis papéis de controlador/operador e direitos. O aceite destes Termos e a ciência da Política são distintos de consentimento para finalidades específicas; não autorizam marketing, tratamento indiscriminado de dados sensíveis nem transferências internacionais por si só. O registro de aceite deve guardar a versão exata dos dois textos e a data/hora de servidor, vinculado à conta e ao restaurante, conforme implementação aprovada. Solicitações sobre dados e encerramento devem usar o canal a ser validado antes da publicação; retenção, exportação e exclusão dependem de regras operacionais e obrigações legais a confirmar. O código desativa restaurantes sem exclusão física ([serviço](../../apps/api/src/modules/restaurantes/restaurantes.service.ts#L145-L151)); há [método interno de backup](../../apps/api/src/modules/restaurantes/restaurantes.service.ts#L543-L558), mas sem rota de exportação integral no [controller](../../apps/api/src/modules/restaurantes/restaurantes.controller.ts#L29-L173) — não prometer exportação automática. Não há prazo contratual de resposta ou descarte definido nesta minuta.

## 5. Conteúdo, restrições e responsabilidade

O restaurante continua responsável pelo conteúdo que insere e autoriza seu processamento nos limites necessários à prestação do serviço e das instruções a formalizar; não transfere a propriedade do conteúdo nem permite uso para publicidade. É proibido acessar dados de outro restaurante, burlar permissões, compartilhar credenciais, inserir conteúdo ilícito ou prejudicar o serviço. Eventual restrição de acesso por uso ilícito, risco concreto de segurança ou ordem legal deverá observar comunicação possível e direitos aplicáveis. Critérios de suspensão, efeitos sobre dados e responsabilidades contratuais ainda dependem de decisão expressa: **não publicar esta cláusula sem completá-los**. Não se promete disponibilidade ininterrupta, resultado comercial ou prazo de suporte não confirmado.

## 6. Pendências obrigatórias

Identidade do prestador, contato, escopo do suporte, regras de suspensão/encerramento, direitos sobre conteúdo, responsabilidade, mudanças comerciais e versão final: confirmar com proprietário e orientação jurídica na [lista única de decisões](facts-and-release-gate.md#decisões-indispensáveis-do-proprietário). Não publicar texto com pendências.

**Referências normativas para revisão:** [LGPD — Lei 13.709/2018, arts. 6, 7, 9, 11, 18, 33, 39 e 46, conforme aplicáveis](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm); [ANPD, guia orientativo de agentes de tratamento, versão 2.0](https://www.gov.br/anpd/pt-br/documentos-e-publicacoes/Segunda_Versao_do_Guia_de_Agentes_de_Tratamento_retificada.pdf/@@display-file/file). Referências não atestam conformidade do produto.
