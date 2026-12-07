# #144 — Evidências de estabilização · 06/12/2026

**Estado: candidata técnica pronta para homologação humana final após publicação do SHA documentado abaixo.**

Branch: `feature/rh-jornadas-ponto-v2`. Checkpoint inicial desta estabilização: `bcb9adeb0bff9a556c98fe1cc05bc2ee77740512`. Candidata funcional publicada: `8dc0c9efe14503f111e4afb98d4f8befefd3b75d`; commit documental posterior: `91c3fca8ba87074ea32f847c2ff898e837b3b118`, sem alteração do runtime. Produção, `main`, `develop` e Railway permaneceram inalterados.

## Resultados conferidos

Conferência documental dos artefatos existentes, sem nova execução das suítes nesta tarefa.

| Evidência | Resultado | Limite |
|---|---|---|
| API: `/home/andrew_devos/.hermes/cache/scratch/supplier-fixture-check/full.json` | **VERIFIED: 724/724**, 77/77 suítes, zero falhas/pendências/erros de runtime; `success=true`. Recontagem dos `assertionResults`: 724 `passed`, 77 entradas em `testResults`. | JSON não comprova exit code do processo nem vínculo com o conteúdo final commitado. |
| Web: `/home/andrew_devos/.hermes/cache/scratch/final-web-20261206-211946/results.json` | **VERIFIED no artefato: 155/155**, zero falhas/cancelados/ignorados/todo; `exit_code=0`. | Comandos e caminho de `web.log` constam no JSON; não equivale a E2E real completo. |
| Lint: mesmo `results.json` | **VERIFIED no artefato: 0 erros, 27 warnings**, `exit_code=0`. | Warnings permanecem; não descrever como lint sem avisos. |
| Focal do coordenador | **Informado pelo coordenador: 63/63, exit 0.** | Sem artefato focal fornecido para conferência independente nesta tarefa; não somar às suítes acima como cobertura distinta. |

O JSON Web registra Node `v26.12.1`, SHA `bcb9adeb0bff9a556c98fe1cc05bc2ee77740512` e `source_unchanged`, `active_runtime_unchanged`, `git_status_unchanged` iguais a `true`. Isso descreve aquela execução, não prova atualização do runtime após correções posteriores.

## Revisão e histórico

`KTNP.md`, seção “Evidências da implementação”, registra aprovação de revisão independente sem bloqueios. Tratar como **aprovação restrita ao escopo/revisão daquele checkpoint**, não revisão global de todas as alterações atuais, não homologação humana. Reassociar revisão e correções ao conteúdo final antes da entrega.

Os números históricos Web 111/111 e API 645/651 do KTNP não são o resultado mais recente conferido: os artefatos acima registram Web 155/155 e API 724/724. Builds e `git diff --check` históricos também não comprovam o estado final atual.

## Resolução das seis falhas anteriores

A regressão inicial registrou 716/722. Comparação isolada entre `bcb9ade` e a árvore atual demonstrou duas classes fora do código de produção:

- 2 expectativas 403 usavam fornecedor sem `FornecedorAcesso` aprovado; a autenticação rejeitava corretamente com 401 antes da autorização. As fixtures agora criam acesso aprovado para o cenário 403 e mantêm teste explícito de 401 sem acesso.
- 4 falhas de cadastro reutilizavam e-mails fixos entre execuções. As fixtures agora usam identidade única por execução.

As três suítes passaram duas vezes, 34/34 em cada execução. A regressão API completa posterior passou 724/724, 77/77 suítes. Nenhuma proteção de autenticação foi reduzida.

## Evidência real da candidata

- Admin autenticado criou `Homologação RH flexível v1`, faixa 1–10 min, referência 5 min, atribuiu ao Colaborador Um com vigência em 06/12/2026 e confirmou persistência após recarga.
- Colaborador autenticado registrou ENTRADA, PAUSA e RETORNO; o Service Worker recebeu notificação Web Push real `Intervalo concluído` no HTTPS privado.
- Cancelamento antecipado em cenário separado: nova PAUSA auditada ID 11 às 22:29; lembrete confirmado para 22:34; RETORNO manual às 22:31:05. Estado persistente: `CANCELADO`, `canceladoEm` 22:31:05 e `aceitoEm` vazio. O lembrete anterior permaneceu `ACEITO_PROVEDOR`, separando entrega e cancelamento.
- Correções administrativas usadas na preparação registraram antes/depois e motivo; nenhum registro de jornada foi inserido diretamente por SQL.
- Build final API/Web terminou com código 0. Runtime Web usa `.next-rh-final`, API `3031`; navegador autenticado renderizou a candidata. Tailscale Serve: `https://talles-avel.taile0ea04.ts.net/` → `http://127.0.0.1:3022`, tailnet only, sem Funnel.

## Backup e restauração

Dump privado: `/home/andrew_devos/.hermes/cache/scratch/rh-v2-final-backup/kaizen-rh-v2-final.dump`. SHA-256: `51980f3bd12ea2f9dcd75cf4d78c2a2d67625e8770c8528799509e2696ff171a`. Restore final ensaiado em `kaizen_rh_v2_restore_check`: 58 migrations, 5 usuários, 1 modelo, 1 atribuição, 6 batidas, 2 lembretes e 1 cancelado. O banco isolado foi removido após a conferência (`removed=true`).

## Gate humano restante

- [ ] Homologação final explícita do proprietário conforme o roteiro abaixo. Não fechar #136/#144 nem promover para `develop`/`main` antes desse aceite.
- [ ] Android físico/tela bloqueada é parte do aceite humano; não foi declarado como automatizado.

Referências: `HANDOFF-HERMES.md`, `KTNP.md`, `PROTOCOLO-HOMOLOGACAO.md` neste diretório.
