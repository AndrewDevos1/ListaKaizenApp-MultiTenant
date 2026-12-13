# Home pública Gestão Kaizen — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar a home aprovada e conectar apresentação, cadastro e login existentes.

**Architecture:** A rota cliente `/` preserva a seleção do painel por perfil e renderiza uma apresentação estática quando não há usuário. Um componente e seu CSS Module concentram o conteúdo público; o restante da autenticação permanece existente.

**Tech Stack:** Next.js 15, React 19, TypeScript, CSS Modules, react-icons, Node 22.22.2.

**Spec:** `docs/superpowers/specs/2026-12-13-public-homepage-design.md`.

## Global Constraints

- Marca “Gestão Kaizen”; título “Mais organização. Mais tempo para seu restaurante.”
- CTAs `/register` e `/login`; copy “Uso gratuito durante o beta.”
- Preservar espera por sessão e cinco destinos autenticados; sem backend, migrações ou dependências novas.
- Demonstração ilustrativa e dados fictícios, sem métricas de clientes ou promessas comerciais novas.
- Preservar tema/preferências do app e os fluxos de cadastro/login/recuperação.

## Review Focus

- Visitante anônimo não pode continuar redirecionado ao login.
- Sessão ainda carregando não pode antecipar um painel pelo perfil armazenado.
- Links da home clara não podem herdar cores ilegíveis do tema escuro.
- Telas estreitas e textos ampliados não podem perder CTAs ou gerar rolagem horizontal.
- A página pública deve continuar legível sem API e sem JavaScript.

## Task 1: Gate e home

**Files:** `apps/web/src/app/page.tsx`, `apps/web/src/components/public-home/PublicHome.tsx`, `apps/web/src/components/public-home/PublicHome.module.css`, `apps/web/src/app/dashboards.test.mjs`.

**Interfaces:** `PublicHome(): React.JSX.Element`, sem props/dados externos; consome somente links estáticos. `useAuth()` e router mantêm a interface atual.

- [x] Ampliar os testes comportamentais do gate para usuário nulo e carregamento pendente; confirmar a falha do redirecionamento anônimo na base.
- [x] Criar componente responsivo com cabeçalho, hero, demonstração, benefícios, passos e chamada final.
- [x] Renderizar o componente para visitante; manter redirects existentes e indicador de sessão para usuário autenticado.
- [x] Executar `node --test apps/web/src/app/dashboards.test.mjs`; esperado: todos os casos aprovados.

## Task 2: Identidade e entrada

**Files:** `apps/web/src/app/layout.tsx`, `apps/web/src/app/login/page.tsx`, `apps/web/src/app/register/page.tsx`.

**Interfaces:** conservar formulários, handlers e rotas atuais. Atualizar nome público/metadados e adicionar link de volta ao início.

- [x] Usar “Gestão Kaizen” nas telas de entrada e nos metadados gerais.
- [x] Executar testes existentes de recuperação/login, cadastro e ProtectedRoute; esperado: aprovação sem alteração de asserções funcionais.

## Task 3: Validação e entrega

**Files:** componente/CSS acima e `apps/web/scripts/public-home.smoke.mjs` para navegação e verificação visual focal.

**Interfaces:** smoke consome somente servidor web local na porta 3030; Playwright/Chromium existentes; API não necessária.

- [x] Construir shared e web com Node 22.22.2; esperado: build aprovado.
- [ ] Verificar links, texto renderizado sem JS, foco, desktop, 390/320px e tema escuro herdado; capturar prévias sintéticas.
- [x] Revisão independente do diff e resultados; resolver regressões concretas.
- [ ] Commit e PR da candidata em branch própria, com evidências e limite explícito de ausência de deploy.

## Registro

A aprovação do visual autoriza implementar; execução nativa nesta sessão com revisão independente ao final. Testes novos se limitam ao comportamento de navegação alterado; apresentação será verificada no navegador, sem testes que apenas espelhem CSS/texto-fonte.

Navegador indisponível nesta sessão: conferência visual permanece pendente, com script preparado. Em seu lugar, foi entregue uma exportação HTML/CSS fiel ao build em `docs/previews/public-home.html`, identificada como prévia e sem scripts. Evidências e instruções para concluir estão em `docs/previews/README.md`.
