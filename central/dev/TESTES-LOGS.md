# Plano de testes — Auditoria, Segurança e Logs

Escopo: `functions/routes.mjs` (helpers `audit`/`secLog`, guards, rotas `/api/admin/audit`,
`/api/admin/security`, `/api/admin/logs/prune`), `schema.sql` (`app.audit_log`, `app.security_log`),
`dev/local.mjs` (fixtures), `views/LogsAdmin.tsx`, `src/App.tsx` (nav), `types.ts`.

Idioma dos resultados: **AUTOMATIZADO** = já cobre em `dev/logstest.mjs` ou `dev/apitest.mjs`;
**SEMI** = precisa de intervenção manual mesmo em local; **PRODUÇÃO** = só verificável no Sites real;
**UI** = navegador/dispositivo, sem equivalente em script.

## 0. Estado atual da verificação

| Verificação | Comando | Resultado |
|---|---|---|
| Sintaxe Edge Function | `node --check functions/routes.mjs` | OK |
| Sintaxe WhatsApp | `node --check functions/whatsapp.mjs` | OK |
| Tipos do SPA | `npx tsc --noEmit` | OK (sem saída) |
| Regression da API (482 casos) | `node dev/logstest.mjs` + harness em porta efêmera | 482 PASS / 0 FAIL |
| Suíte de logs (52 casos) | `node dev/logstest.mjs` | 52 PASS / 0 FAIL |

`dev/logstest.mjs` sobe `startLocalBackend(application)` em porta aleatória, roda as requisições
contra o próprio servidor HTTP local e inspeciona `runtime.tables.audit_log` / `security_log`.
Ele é o executor das linhas marcadas **AUTOMATIZADO** abaixo.

Observação: `central/src/data/dev-status.json` **não existe** no repositório (nem referência a
`dev-status` em código). Não havia o que atualizar; o status acima está nesta tabela.

## 1. Preparação

Local com fixtures:

```sh
npm run dev            # http://127.0.0.1:5173  (SPA + backend em memória)
# console de controles: http://127.0.0.1:5173/__local/
```

Regression HTTP contra o dev server já de pé:

```sh
node dev/apitest.mjs                          # usa 5173
node dev/logstest.mjs                         # backend próprio, porta efêmera
```

Massa de dados mínima para os blocos manuais (criar em `/__local/` + telas do app):

| Persona | level | cargo do membro | funcao | Serve para |
|---|---|---|---|---|
| P1 | admin | (sem vínculo) | — | edit() por level puro |
| P2 | admin | GERAL | — | **admin legado**: level vence, guards de cargo negam |
| P3 | membro | DIRETORIA | — | agenda/contas/estoque/chamada permitem |
| P4 | membro | CONSELHO | — | agenda/estoque permitem, contas/mensalidade negam |
| P5 | membro | GERAL | MENSALIDADE | só mensalidade |
| P6 | membro | GERAL | CHAMADA | só conferir presença |
| P7 | membro | GERAL | — | tudo nega exceto RSVP/presença próprios |
| P8 | membro | GERAL, `status=bloqueado` | — | trava de sessão |

Para promover P2 (level `admin` com cargo legado) não existe rota de escrita de `level`:
o caminho real é `UPDATE app.users SET level='admin' WHERE id=...` via Sites/SQL. Reproduzir em
local editando `runtime.tables.users` no console ou criando o usuário com `level` alterado.

## 2. T1 — Fluxos de login (web e APK)

| ID | Cenário | Ação | Esperado | Cobertura |
|---|---|---|---|---|
| T1.1 | Primeiro acesso sem contas | `POST /api/auth/bootstrap` | 201, sessão emitida, `audit_log` ganha `login` com `detail.first_account=true`, `entity='user'`, `owner_id` = site | AUTOMATIZADO |
| T1.2 | Login correto (web) | `POST /api/auth/login` | 200 + cookie `__Host-app_auth.session`; 2ª linha `login` com `detail=null` (senha/token nunca aparecem) | AUTOMATIZADO |
| T1.3 | Senha errada | `POST /api/auth/login` senha inválida | 401 `invalid_credentials`; `security_log.login_failed` com `email`, `ip`, `route`, `client`; **nenhuma** linha em `audit_log` | AUTOMATIZADO |
| T1.4 | E-mail inexistente | mesma rota, senha válida para outro cadastro | 401 `invalid_credentials` idêntico (não revela se o e-mail existe), `login_failed` gravado | AUTOMATIZADO |
| T1.5 | Conta pendente | aceitar convite antes | 403 `invite_pending`; **sem** registro de segurança (não é ataque) | SEMI |
| T1.6 | Conta bloqueada | P8 loga | 403 `account_blocked` + `security_log.login_blocked` com `user_id` | SEMI |
| T1.7 | Logout | `POST /api/auth/logout` | 200, cookie limpo, sessão revogada; nenhum log novo | SEMI |
| T1.8 | APK (`client:'apk'`) | login com corpo `{client:'apk'}` | 200 com `token`/`expires_at` no corpo e **sem** cookie; `audit_log.login` presente; `security_log.client='apk'` quando falha | AUTOMATIZADO (parcial: token no corpo) + UI no aparelho |
| T1.9 | Sessão falsificada | `Authorization: Bearer <lixo>` | 401 `login_required`; nada escrito em `security_log` (não é credencial errada) | AUTOMATIZADO (apitest) |

## 3. T2 — RBAC / guards de permissão

Regra central: **cada 403 nasce de um guard e produz exatamente uma linha**
`security_log.event='forbidden'` com `user_id`, `email`, `client`, `ip`, `route` e `detail.guard` ∈
`edit | agenda | mensalidade | contas | estoque | chamada`. Sem `email`/`client` o painel exibe
apenas "usuário do clube", e o `ip` fica nulo quando o gateway não expõe cabeças de origem.

| ID | Persona | Rota | Esperado | Cobertura |
|---|---|---|---|---|
| T2.1 | P7 | `POST /api/members` | 403 `forbidden`, guard `edit` | AUTOMATIZADO |
| T2.2 | P7 | `GET /api/contas` | 403, guard `contas` | AUTOMATIZADO |
| T2.3 | P7 | `GET /api/admin/audit` | 403 (leitura de log é `edit`) | AUTOMATIZADO |
| T2.4 | P7 | `POST /api/events` sem vínculo | 403, guard `agenda` | SEMI |
| T2.5 | P2 (**admin legado**) | qualquer `edit()` | 2xx — `level` manda, cargo irrelevante; nenhum `forbidden` | SEMI |
| T2.6 | P2 (cargo GERAL) | `GET /api/contas` | 403 guard `contas` mesmo sendo admin — documenta que os guards não são redondos | SEMI |
| T2.7 | P3 | contas / estoque / agenda / chamada | todas 2xx, zero `forbidden` | SEMI |
| T2.8 | P4 | agenda e estoque 2xx; contas 403 (guard `contas`), mensalidade 403 (guard `mensalidade`) | SEMI |
| T2.9 | P5 | `PATCH /api/mensalidade` 2xx + `audit.mensalidade_update`; `POST /api/estoque` 403 guard `estoque` | SEMI |
| T2.10 | P6 | `POST /api/events/:id/conferir` 2xx + `audit.rsvp_conferir`; `POST /api/events` 403 guard `agenda` | SEMI |
| T2.11 | qualquer | valor de `cargo`/`funcao` fora da lista | 400 `invalid_input` (nunca permissão silenciosa) | AUTOMATIZADO (apitest) |
| T2.12 | P7 | três 403 seguidos em rotas diferentes | três linhas, rotas e guards corretos, `user_id` do P7 | AUTOMATIZADO |
| T2.13 | qualquer | negação **não** gera auditoria de escrita | contagem de `member_create` não muda após 403 | AUTOMATIZADO |

## 4. T3 — Gating de status/conta

| ID | Cenário | Esperado | Cobertura |
|---|---|---|---|
| T3.1 | `status='bloqueado'` após sessão ativa | próximo request 401 `login_required`; sessões revogadas no PATCH (`auth.revokeUserSessions`) | SEMI |
| T3.2 | `DELETE /api/users/:id` | sessões apagadas, 401 imediato com o cookie antigo, `audit.user_delete` (detail `null`) | SEMI |
| T3.3 | Reenvio de convite | `audit.user_invite_reset` com detail **nulo** — o token nunca é gravado | AUTOMATIZADO (presente no rota) |
| T3.4 | `POST /api/users` | convite enviado; `audit.user_create` guarda só `{name}`; resposta guarda o token, o log não | AUTOMATIZADO |
| T3.5 | Conta com `member_id` de outro clube | 404/403 antes de escrever (`owned()`), sem auditoria | SEMI |

Não existe gating de plano/assinatura neste backend (nenhuma rota `/api/plan-status`), então este
bloco cobre apenas o ciclo de vida da conta.

## 5. T4 — Escopo de dados (multi-tenant)

| ID | Cenário | Esperado | Cobertura |
|---|---|---|---|
| T4.1 | Clube A cria evento; trocar `/__local/` para Conta B | `GET /api/events` de B não contém o evento de A | AUTOMATIZADO (apitest) |
| T4.2 | B tenta `PATCH`/`DELETE` de objeto de A | 404 `owned()` antes de qualquer escrita; zero `audit_log` de B | SEMI |
| T4.3 | Inserir manualmente em `audit_log` uma linha de `owner_id` alheio | nunca aparece em `GET /api/admin/audit` (filtro `eq('owner_id', user.id)`) | AUTOMATIZADO (variação) |
| T4.4 | `POST /api/admin/logs/prune` no clube A | apaga auditoria antiga **só** de A | SEMI (exige dois clubes no prod) |
| T4.5 | prune do clube A | `security_log` é global por design: não tem `owner_id`, logo o prune é transversal. Confirmar que isto é aceitável para a liderança antes de expor o botão em múltiplos clubes | PRODUÇÃO |
| T4.6 | `/api/admin/audit` como membro | 403 e nenhum vazamento de nomes/outros clubes no corpo | AUTOMATIZADO |

## 6. T5 — Rate limiting

Janela fixa: `login` 10/15min por `clientKey:email`, `bootstrap` 5/h, `invite` 10/15min.

| ID | Cenário | Esperado | Cobertura |
|---|---|---|---|
| T5.1 | 11ª tentativa com a mesma chave+e-mail | 429 `rate_limited` e **exatamente** um `security_log.event='rate_limited'` por tentativa negada, com e-mail, `route`, `ip` | AUTOMATIZADO |
| T5.2 | Tentativas contra e-mails diferentes | cada e-mail tem seu balde; nenhum 429 indevido | AUTOMATIZADO (apitest) |
| T5.3 | Mesma origem com `x-forwarded-for` diferente | buckets separados; `security_log.ip` reflete o header | SEMI |
| T5.4 | Passar a janela (relógio/`reset-limiter`) | volta a autenticar; nenhuma linha nova de `rate_limited` | AUTOMATIZADO (`/__local/control reset-limiter`) |
| T5.5 | 6º bootstrap em 1h | 409/429 conforme limiter, sem log de segurança (o limiter de bootstrap não é instrumentado) | SEMI |
| T5.6 | 11º `accept-invite` em 15min | 429; `login_failed` **não** é escrito nesse caminho | SEMI |
| T5.7 | Trava não vira bypass | 429 não emite sessão, não zera contagem de `login_failed` | AUTOMATIZADO |

## 7. T6 — Registro de segurança (conteúdo)

Invariantes (verificadas por varredura de string no `logstest`):

1. Nenhum `security_log`/`audit_log` contém senha (texto puro ou hash), token de sessão, token de
   convite ou URL assinada.
2. `detail` de `forbidden` só tem `{guard}`.
3. `ip` vem de `request.headers.get('x-forwarded-for')` (pode ser lista `client, proxy`); o log
   guarda o header cru e a UI exibe o primeiro salto.
4. `email` é gravado minúsculo/normalizado como no request body — nunca o `password`.
5. `route` é o caminho sem query string.

| ID | Cheque | Cobertura |
|---|---|---|
| T6.1 | varredura `!/senha/i` e `!token` sobre as duas tabelas após todo o fluxo | AUTOMATIZADO |
| T6.2 | nenhuma sequência de 40+ chars `[A-Za-z0-9_-]` (padrão de token) nas duas tabelas | AUTOMATIZADO |
| T6.3 | hash PBKDF2 (`password_hash`) jamais copiado para `detail` | SEMI |
| T6.4 | `client` só assume `apk`/`web` (outro valor vira `web`) | SEMI |

## 8. T7 — Registro de auditoria (conteúdo)

Vocabulário esperado de `action` (36 chamadas ativas):
`login`, `event_create|update|delete`, `rsvp_self|override|conferir`,
`member_create|update|delete`, `user_create|update|delete|invite_reset`,
`meeting_create|update|delete`, `attendance_update|bulk|self`,
`estoque_create|update|delete`, `nota_create|update|delete`, `contas_update`,
`mensalidade_update`, `whatsapp_send`, `email_send`, `flyer_delete`,
`reminder_create|delete`, `data_seed`, `logs_prune`.

| ID | Cheque | Esperado | Cobertura |
|---|---|---|---|
| T7.1 | `event_create` | `entity='event'`, `entity_id` = uuid do evento, `detail={title,kind,source,fixado}` | AUTOMATIZADO |
| T7.2 | `event_update` | `detail={fields:[nomes...]}`, sem valores; `updated_at`/`version` filtrados | AUTOMATIZADO |
| T7.3 | `event_delete` | `detail.title` preservado (prova do que sumiu) | AUTOMATIZADO |
| T7.4 | `member_create/update/delete` | `{name,cargo}` na criação, `{fields}` na edição, `null` na exclusão | SEMI |
| T7.5 | `rsvp_*` | nunca o texto livre da justificativa — só status/ids | SEMI |
| T7.6 | `whatsapp_send` | `{to: quantidade}`/`{invite:true}`; **nenhum número de telefone, corpo da mensagem ou link de convite** | SEMI |
| T7.7 | `email_send` | ids e contagem; sem destinatário em texto livre | SEMI |
| T7.8 | `contas_update` | `entity_id = categoria/competencia` (a rota não tem uuid próprio) | SEMI |
| T7.9 | `attendance_*` / `mensalidade_update` / `estoque_*` / `nota_*` | `actor_id`/`actor_name` = quemlogou, `owner_id` = clube | AUTOMATIZADO |
| T7.10 | falha da tabela de log | escrita do clube continua 2xx (helper nunca lança) | AUTOMATIZADO |
| T7.11 | 403/404/409 | nenhuma auditoria gravada na rota negada | AUTOMATIZADO |
| T7.12 | escrita idempotente repetida (mesmo `body.id`) | 2ª chamada não duplica `*_create` | SEMI |
| T7.13 | `created_at` ISO com fuso (`Z`), ordenável | ok | AUTOMATIZADO |

## 9. T8 — Rotas de consulta (`/api/admin/*`)

| ID | Cenário | Esperado | Cobertura |
|---|---|---|---|
| T8.1 | `GET /api/admin/audit` sem sessão / membro | 401 / 403 (+1 `forbidden`) | AUTOMATIZADO |
| T8.2 | forma da resposta | `{items:[…], has_more:bool}` ordenado por `created_at` DESC | AUTOMATIZADO |
| T8.3 | `?limit=5` | 5 itens, `has_more=true` | AUTOMATIZADO |
| T8.4 | `?limit=1e9` | truncado em 500 | SEMI |
| T8.5 | `?limit=abc` / `?limit=0` / ausente | cai para 100 (fallback `|| 100`) | SEMI |
| T8.6 | `?before=<created_at do último item>` | só itens estritamente anteriores; sem repetição nem buraco quando há mesmo milissegundo | AUTOMATIZADO (checar empate de timestamp em produção) |
| T8.7 | `?action=event_create` | só esse tipo | AUTOMATIZADO |
| T8.8 | `?action=inexistente` | `items: []`, `has_more:false`, 200 | SEMI |
| T8.9 | `GET /api/admin/security` | 200; `items` só com `id,event,email,user_id,ip,route,client,detail,created_at` | AUTOMATIZADO |
| T8.10 | `?event=forbidden` | filtro ok; combinado com `before` funciona junto | SEMI |
| T8.11 | `POST /api/admin/logs/prune` | `{ok:true,purged:n}`; apaga `created_at < agora-90d`; `audit.logs_prune` com `{purged}` | AUTOMATIZADO |
| T8.12 | prune como membro | 403 + `forbidden`; nenhuma linha removida | AUTOMATIZADO |
| T8.13 | prune idempotente (2× seguidas) | 2ª `purged=0` | SEMI |
| T8.14 | prune com >500 linhas antigas | varre 500 por chamada; documentar que pode exigir cliques repetidos | SEMI |
| T8.15 | rota `POST /api/admin/audit` | 404 `not_found` (método não existe) | SEMI |
| T8.16 | 404 final preservado | rotas novas não engoliram `fail('not_found',404)` | AUTOMATIZADO (apitest) |

## 10. T9 — UI `LogsAdmin` (`/#/logs`)

| ID | Cenário | Esperado | Cobertura |
|---|---|---|---|
| T9.1 | nav por nível | item **Logs** aparece só para `me.level==='admin'` (mesmo gate de Usuários); some para membro | UI |
| T9.2 | deep link `/#/logs` como membro | cai na visão padrão (`#/agenda`), sem fetch autenticado, sem tela vazia quebrada | UI |
| T9.3 | primeira render | `Spinner` e depois as duas abas com contagens | UI |
| T9.4 | trocar aba Auditoria ↔ Segurança | filtros/busca/itens independentes por aba | UI |
| T9.5 | Select de filtro | opções = união dos valores já vistos (acumuladas); escolher dispara refresh com `action=`/`event=` | UI |
| T9.6 | busca livre (autor, ação, IP) | filtra em memória na aba ativa; limpar devolve tudo | UI |
| T9.7 | "Carregar mais" | usa `before` = `created_at` do último item da aba, faz append sem duplicar, `Spinner` no botão, some quando `has_more=false` | UI |
| T9.8 | requisição antiga chegando depois | `requestSeq` descarta o resultado obsoleto (trocar filtro rapidly não misturar listas) | UI |
| T9.9 | abas com zero registros | `EmptyState` (não tela em branco) | UI |
| T9.10 | 401/500 no fetch | toast com `message(error)`, `loading` volta a false, botão Atualizar disponível | UI |
| T9.11 | "Purgar >90 dias" | abre `ConfirmDialog` ("Purgar registros anteriores a 90 dias?"); cancel = nenhuma chamada; confirmar = POST + toast + refresh | UI |
| T9.12 | prune negado (perda de admin no meio) | 403 vira toast, nada some da tela | UI |
| T9.13 | badges de cor | delete/logs_prune `--blood`, envios `--amber`, criação/login/seed `--acid`, edição `--steel`; segurança: forbidden/rate_limited `--blood` | UI |
| T9.14 | datas | formato `pt-BR` curto (`dd/MM/yy, HH:mm`), sem ISO cru na tela | UI |
| T9.15 | `<details>` do detail | resumo `chave: valor` e JSON expandido; `detail=null` não abre nada | UI |
| T9.16 | autor próprio | pill **você** quando `actor_id === me.id` | UI |
| T9.17 | linha de segurança sem `email` (ex.: `forbidden`) | renderiza sem `undefined`; mostra rota, primeiro salto do IP e cliente | UI |
| T9.18 | responsivo 360px | sem transbordamento horizontal nas duas abas; sem clique fantasma (padrão do projeto) | UI |
| T9.19 | tema claro/escuro | cores só via variáveis, texto legível em ambos | UI |
| T9.20 | hash routing | entrar/sair de `/#/logs` não perde o estado das outras telas | UI |

## 11. T10 — App nativo (`mobile/`, Capacitor WebView)

O APK aponta para a URL do site (`capacitor.config.json → server.url`) e mantém o bundle empacotado em `www/`; o build
SPA é o mesmo de `central`, então a superfície de log é a mesma, com duas diferenças: sessão por
token no corpo e `client='apk'`.

| ID | Cenário | Esperado | Cobertura |
|---|---|---|---|
| T10.1 | Login no aparelho | `audit_log.login` + nenhum `security_log`; `client='apk'` | PRODUÇÃO |
| T10.2 | Senha errada no aparelho | `security_log.login_failed` com `client='apk'` e `ip` do gateway móvel | PRODUÇÃO |
| T10.3 | Bearer persistido (30 dias) | requests autenticados não geram `login` extra | PRODUÇÃO |
| T10.4 | Tela de Logs no WebView | `__Host-` cookie não existe lá; a página usa Bearer e lista os itens; se o WebView bloquear, o erro aparece como toast e não como tela morta | UI/PRODUÇÃO |
| T10.5 | Pré-voo `OPTIONS` de origem nativa | 204 com `authorization` liberado (já no apitest) | AUTOMATIZADO |
| T10.6 | Expiração/revogação no aparelho | 401 `login_required` e UI volta para login; sem loop de re-request | PRODUÇÃO |
| T10.7 | Rebuild+sync | `npm --prefix mobile run sync:android` após `npm run build` do central; nenhum erro novo de bundle | PRODUÇÃO |

## 12. Casos de borda / vigiar regressão

- **Timestamps iguais**: inserts no mesmo milissegundo podem cortar itens no cursor `before`
  (estritamente `<`). Checar com carga real em produção (T8.6).
- **`JSON.parse(JSON.stringify(detail))`** descarta `undefined`, `Date` e funções; garantir que
  nenhum detail depende de objeto não serializável.
- **Guard async**: `edit()` e companhia agora são `await`; qualquer chamada esquecida viraria
  Promise não aguardada e **permitiria** a escrita negada. Checar `grep -n "^\s*edit();" functions/routes.mjs`
  retornar vazio sempre.
- **Custo por request**: `audit` é `await` dentro da função; medições de latência em rotas com
  vários logs (ex.: `attendance_bulk`) não devem estourar o limite do runtime.
- **Volume**: `security_log` é global e cresce com brute force; monitorar contagem e validar a
  política de 90 dias no clube real. O cliente também é responsável pelo ruído: só chama `/api/contas`
  e `/api/contas/notas` quando `can_contas` veio true do `/api/auth/*|/api/me`. Chamar às cegas e
  engolir o 403 produz "Permissão negada" de carregamento normal, que mascara a negação real.
- **Ordem de escrita**: o log é gravado *depois* da operação e *antes* da resposta; se o runtime
  cortar a função no retorno, a linha pode se perder (observar em produção).

## 13. Critérios de aceite

1. Toda negação de permissão deixa exatamente um `security_log` com `guard` correto.
2. Toda mutação significativa da lista do §8 deixa um `audit_log` com `owner_id`, `actor_id`,
   `actor_name`, `entity`, `entity_id` e `detail` pequeno.
3. Nenhuma senha, hash, token de sessão/convite ou URL assinada aparece nas duas tabelas.
4. Falha de escrita em `audit_log`/`security_log` jamais transforma uma operação válida em erro.
5. `/api/admin/audit|security` são restritas a admin, paginadas (≤500) e ordenadas do mais recente.
6. `prune` remove apenas `>90 dias` e é ele próprio auditado.
7. `/#/logs` é invisível para não-admin e funcional para admin (abas, filtro, carregar mais, purgar).
8. `dev/apitest.mjs` segue 100% verde (sem regressão) e `dev/logstest.mjs` idem.
9. Fluxo APK (login/refresh) mantém a paridade de logs com o fluxo web.
