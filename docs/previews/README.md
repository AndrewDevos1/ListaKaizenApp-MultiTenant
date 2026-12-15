# Prévia da home pública

`public-home.html` é uma exportação estática do HTML prerenderizado e dos CSS do build da candidata. Pode ser aberto diretamente no navegador. É uma referência visual: não contém o JavaScript de autenticação, não chama a API e não representa um deploy. Os botões de cadastro e login abrem o domínio público atual, em outra aba. Os dados da ilustração são fictícios.

## Validação registrada em 13/12/2026

- Node 22.22.2: build shared e build completo da Web aprovados, incluindo TypeScript/CSS Modules. Avisos de lint preexistentes em arquivos fora do diff.
- Lint dos arquivos TSX alterados: aprovado.
- Testes focais: 16/16, zero skips. Incluem visitante sem redirect, espera por sessão, destinos dos cinco perfis e regressões existentes de login/cadastro/proteção.
- Antes da implementação, o teste novo do visitante falhou por redirecionar para `/login`; após a alteração, passou.
- Revisão independente: nenhum problema concreto de autorização/navegação no diff; 6/6 testes do gate reexecutados pelo revisor. Corrigidos o contraste da legenda demonstrativa e a rolagem das âncoras sob movimento reduzido.
- HTML do build confirmado com conteúdo público prerenderizado; exportação sem scripts nem dependências de CSS externo.
- **Navegador desktop/mobile: pendente.** O executável Chromium local estava ausente; o download oficial retornou HTTP 403. O navegador remoto não alcançou o servidor local e não pôde inspecionar a página de erro. Nenhum desses resultados foi convertido em aprovação visual. O script abaixo está preparado, mas sua execução não terminou neste ambiente.
- Sem API/banco reais, envio de e-mail, merge ou deploy nesta implementação. #181/#182 mantêm seu estado anterior.

## Conferência focal no ambiente do executor

Usar a branch `feature/public-homepage` em checkout próprio, preservando outros trabalhos. Com as dependências já instaladas e Node 22.22.2:

```sh
npm run build --workspace=shared
npm run build --workspace=apps/web
npm run start --workspace=apps/web -- --port 3030 --hostname 127.0.0.1
```

Em outro terminal, com Chromium já disponível ao Playwright:

```sh
node apps/web/scripts/public-home.smoke.mjs
```

Se o navegador instalado não estiver no local padrão do Playwright, definir `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` para o executável existente. O script aceita somente servidor local (`HOME_PREVIEW_URL`, padrão `http://127.0.0.1:3030`), bloqueia recursos externos e não submete formulários. Verifica navegação, âncoras, teclado, tema escuro herdado, larguras 390/320px, HTML sem JavaScript e preferência de movimento reduzido. Gera duas capturas sintéticas em `docs/previews/`.

Também conferir visualmente o enquadramento e a legibilidade em desktop/celular; sucesso do script não substitui olhar o layout. Esta é a única verificação de entrega ainda pendente, além da decisão de publicação. A revisão do visual não exige repetir o cadastro real nem reabrir a investigação de segurança.
