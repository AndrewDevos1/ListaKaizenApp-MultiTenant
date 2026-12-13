# Home pública — Gestão Kaizen

## Aprovação e objetivo

Em 13/12/2026, o proprietário aprovou a proposta visual clara com azul e autorizou a implementação: “ótimo, gostei muito, pode seguir”. A home apresenta o produto a novos restaurantes e oferece acesso evidente ao cadastro e ao login. Esta entrega prepara uma candidata revisável; publicação exige o procedimento de entrega do projeto.

## Abordagem

Foram considerados uma apresentação centrada em fotografias de restaurantes e um layout centrado no próprio produto. A segunda opção foi recomendada e aprovada: texto à esquerda, demonstração ilustrativa de listas/rotinas à direita, fundo claro, títulos em azul profundo e botões azuis. A imagem aprovada é referência visual; a página será HTML/CSS responsivo, não uma imagem clicável.

## Conteúdo e comportamento

- Marca “Gestão Kaizen” na home e nas telas de login/cadastro.
- Título: “Mais organização. Mais tempo para seu restaurante.”
- Descrição: “Listas, rotinas e equipe em um só lugar. Organize o dia a dia e acompanhe o que precisa acontecer.”
- CTAs “Criar meu restaurante” para `/register` e “Entrar” para `/login`.
- Cabeçalho com âncoras Recursos/Como funciona; benefícios de listas/compras, solicitações e rotinas; três passos para começar; chamada final e rodapé com links existentes.
- “Uso gratuito durante o beta.” Sem promessa de gratuidade permanente, planos comerciais, depoimentos ou métricas inventadas.
- Demonstração estática com dados fictícios e identificação de prévia ilustrativa. Nenhuma consulta de dados de restaurantes para montar a home.
- Visitantes permanecem em `/`; pessoas autenticadas aguardam o término de `useAuth().loading` e seguem aos mesmos destinos atuais: SUPER_ADMIN `/admin/global`, ADMIN `/admin/dashboard`, SUPPLIER `/supplier`, CONTADOR `/contador`, demais `/collaborator/dashboard`.
- No celular, título e CTAs precedem a demonstração. Links acessíveis por teclado, foco visível, contraste e preferência por movimento reduzido.

## Limites e escolhas de implementação

Usar Next.js, React, CSS Modules e react-icons já presentes. Nenhuma dependência nova, alteração de API, banco, fluxo de confirmação, pagamento ou autorização. Manter o gate de sessão em `app/page.tsx`, isolando a apresentação em componente próprio. Estilos da home devem resistir ao `data-theme=dark` deixado pelo aplicativo sem alterar a preferência do usuário ou o CSS global. O alinhamento das telas de entrada é de nome e navegação de retorno, sem redesenhar formulários.

## Verificação

Testar visitante sem redirecionamento, espera de sessão e cinco destinos autenticados. Executar regressões focais existentes de login/cadastro, build web e inspeção Chromium em desktop/celular, inclusive herança de tema escuro. Revisão independente focal ao final. Não é necessário conectar API/banco ou enviar e-mails para validar esta apresentação.
