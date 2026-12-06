# Web Push reutilizado — contrato para o assistente de intervalo

**Data:** 04/12/2026. **Issues:** #138 e #140. A fila e o endpoint do lembrete ainda dependem do spike #137.

## API de inscrição implementada

Os caminhos abaixo são relativos à base `/api` já configurada no cliente. JWT e papéis existentes continuam obrigatórios nas operações da conta. Personificação não pode consultar, registrar ou remover inscrições de outra identidade.

| Operação | Entrada | Resposta/efeito |
| --- | --- | --- |
| GET `/v1/push/vapid-public-key` | — | `{ publicKey }`; string vazia quando configuração ausente/inválida. Nunca retorna chave privada. |
| POST `/v1/push/subscription-status` | `{ endpoint, keys: { p256dh, auth } }` | `{ subscribed: true, id }` somente para proprietário e chaves coincidentes; caso contrário `{ subscribed: false }`. |
| POST `/v1/push/subscribe` | Mesma entrada | `{ id, subscribed: true }`; idempotente para a mesma inscrição/conta/chaves. Conflito409 genérico se o endpoint existente não corresponde. |
| DELETE `/v1/push/subscribe` | `{ endpoint }` | Exclusão idempotente limitada ao usuário; considera o texto original e a URL canônica. |

O DTO aceita também `expirationTime` opcional do `PushSubscription.toJSON()` para compatibilidade com clientes existentes. Esse campo não determina a validade de um lembrete. O cliente novo envia apenas os campos necessários.

A constraint unique do endpoint decide a corrida de duas criações. Após `P2002`, o serviço relê o vencedor e volta a conferir proprietário/chaves. Não existe transferência silenciosa de inscrição nem atualização arbitrária de chaves. A resposta nunca contém endpoint, `auth`, `p256dh` ou proprietário de outra conta.

Essa comparação é reconciliação de uma inscrição, não um desafio criptográfico da chave privada do navegador. A validação confere base64url, segredo de 16 bytes e ponto público P-256 válido.

## Conta, navegador e abas

O hook só declara inscrição ativa depois da confirmação do servidor. Permissão continua sendo solicitada por gesto explícito. Ativação durante personificação fica indisponível; respostas antigas de perfil e 401 não substituem ou encerram a sessão nova.

As mutações de inscrição usam [Web Locks nativo](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) da origem. Um metadado local contém apenas ID do usuário e SHA-256 do endpoint; não guarda token, endpoint bruto ou chaves. Logout de uma conta não revoga a inscrição confirmada de outra aba. Um status negativo não provoca revogação automática de outro proprietário.

Login e troca de identidade exigem revogação local confirmada da inscrição anterior quando aplicável. Falha apenas na remoção remota não impede a troca se o navegador já revogou. Sucesso remoto sozinho não basta se a inscrição local permanece. O logout sempre remove a autenticação, mesmo com falha do push. Se a troca não puder ser confirmada, a interface apresenta orientação recuperável para tentar novamente ou desativar as notificações do site.

A ativação requer Web Locks e Web Crypto em contexto seguro, além das APIs Push/Notification/Service Worker. Sem esse suporte, o push fica indisponível e o contador continua independente. Navegadores sem Web Locks ainda podem fazer login quando não há inscrição anterior; não há fallback que declare coordenação segura usando somente memória.

Cleanup tem espera limitada a 2,5s e a interface limita a espera da operação push a 15s, após a permissão. A [aquisição de lock pode ser cancelada](https://developer.mozilla.org/en-US/docs/Web/API/LockManager/request); uma operação nativa já iniciada mantém a exclusão até terminar. Contexto/geração invalidam trabalho antigo. A resposta 401 não espera pelo lock que seu próprio chamador mantém: rejeita a requisição, libera o chamador e faz cleanup/redirecionamento de forma desacoplada, condicionado à ausência de nova sessão.

As verificações entre abas usam simulação de fronteiras do navegador. Confirmar a coordenação nos navegadores reais de #142/#143 e não interpretar esses testes como entrega push comprovada.

## Destinos e conteúdo

A validação é aplicada ao registrar e novamente ao enviar, incluindo registros legados. Aceita HTTPS na porta 443, sem credenciais, fragmento, controles ou barra invertida, usando a URL canônica no transporte.

| Provedor | Host permitido | Fonte primária |
| --- | --- | --- |
| Google/FCM | `fcm.googleapis.com`, exato | [Web Push Protocol](https://web.dev/articles/push-notifications-web-push-protocol) |
| Mozilla | `updates.push.services.mozilla.com`, exato | [Autopush](https://mozilla-services.github.io/autopush-rs/) |
| Apple | Subdomínios de `.push.apple.com` | [Web Push da Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) |
| Microsoft | `notify.windows.com` e subdomínios de `.notify.windows.com` | [WNS](https://learn.microsoft.com/en-us/windows/apps/develop/notifications/push-notifications/wns-overview) |

Essa allowlist impede URLs arbitrárias, IPs locais e domínios com sufixos enganosos. Não implementa pinning de IP obtido por DNS. A biblioteca [web-push 3.6.7](https://github.com/web-push-libs/web-push/blob/v3.6.7/src/web-push-lib.js), já existente no projeto, não segue redirecionamentos; respostas 3xx são falhas permanentes. Confirmar provedores reais no laboratório, especialmente Edge/iOS; não ampliar curingas para domínios inteiros como `googleapis.com`.

O backend limita o deep link a caminho interno. O SW valida a mesma origem novamente ao mostrar e abrir a notificação. O payload pode acrescentar `tag` e `expiresAt` aos campos existentes `title`, `body` e `url`.

Se um push atrasado chegar após `expiresAt`, o SW mostra um aviso genérico visível, sem o texto antigo do intervalo. O bloqueio principal deve ocorrer no worker e pelo TTL curto: [Edge exige mensagem visível](https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/how-to/push). Não prometer silêncio garantido depois de um envio já aceito pelo provedor.

## Transporte para o futuro worker

`PushService.sendToUser(usuarioId, payload, options?)` preserva os dois chamadores existentes. As opções adicionais são internas, não um endpoint público de envio:

```ts
{
  restauranteId?: number;
  subscriptionIds?: number[];
  excludeSubscriptionIds?: number[];
  ttlSeconds?: number;
  timeoutMs?: number;
  topic?: string;
  expiresAt?: Date;
}
```

Todos os IDs são combinados com o usuário, vínculo ativo/aprovado e, quando informado, restaurante. Um filtro de inscrições nunca amplia o destinatário. `subscriptionIds: []` seleciona nenhuma inscrição.

O resultado contém `status: processed | disabled | expired` e `results`, com um item por inscrição selecionada. Os estados por inscrição são `accepted`, `invalid`, `transient-failure`, `permanent-failure` e `expired`; podem incluir `statusCode` e `retryAfterSeconds`. Nenhum erro bruto, header, chave ou endpoint é devolvido ao chamador.

- `accepted` significa somente aceito pelo provedor. Não significa entrega ao aparelho.
- 404/410 tornam a inscrição inválida e provocam remoção idempotente. Falha da limpeza não transforma o resultado em sucesso.
- 408/429/5xx e erro de rede são candidatos a retry. O worker deve respeitar `Retry-After`, o limite de tentativas e `expiresAt`.
- Demais respostasHTTP são permanentes. Não apagar automaticamente uma inscrição por401/403 do provedor: a configuração VAPID pode ser a causa.
- `disabled` representa VAPID indisponível. `processed` com `results: []` representa ausência de inscrições elegíveis; não contar como aviso enviado.
- O prazo é conferido antes da consulta e novamente antes de cada envio; o TTL não excede o tempo restante. O timeout oferecido pela biblioteca é de inatividade do socket, não um prazo absoluto para toda a requisição.

O TTL padrão de28 dias foi preservado para notificações existentes. **O lembrete deve passar TTL curto e `expiresAt` explicitamente**, conforme o KTNP. Registrar as inscrições aceitas antes de repetir outras, usando `excludeSubscriptionIds`. Um crash entre aceiteHTTP e persistência ainda pode duplicar; `topic`/`tag` reduzem duplicidade, sem garantia de entrega exatamente uma vez.

## Corte de cancelamento

O worker e a batida usam o mesmo advisory lock por colaborador/restaurante. Enquanto o worker decide, ele relê a última batida e muda o lembrete para `PROCESSANDO` na mesma transação. RETORNO/SAÍDA confirmado antes desse corte cancela o `PENDENTE`; portanto não chama o provedor. Depois do corte, a batida não espera o provedor: ela permanece manual e é confirmada normalmente. Um push já em trânsito ou aceito pelo provedor não pode ser revogado; o `expiresAt`/TTL curto e o Service Worker limitam conteúdo atrasado. Esse é o limite explícito, não promessa de silêncio após aceite remoto.

## Vincular o lembrete ao dispositivo escolhido

O contrato proposto de #140 passa a receber `{ pausaId, subscriptionId }`. O ID vem de um status positivo ou registro confirmado do navegador. O backend deve verificar novamente que esse ID pertence ao colaborador direto e está elegível no tenant; duração e prazo continuam derivados exclusivamente no servidor.

Preservar a unicidade por pausa/usuário/tenant e vincular o lembrete à inscrição escolhida. Uma segunda aba com a mesma inscrição recebe o mesmo lembrete. Outro dispositivo não deve substituir o primeiro silenciosamente: devolver conflito recuperável e exigir cancelamento explícito antes de ativar naquele dispositivo. Não usar `sendToUser` sem `subscriptionIds` no worker desta funcionalidade.

Este documento define o contrato que será implementado após o spike. Ele não afirma que persistência, worker, cancelamento por RETORNO ou opt-in por pausa já existem.
