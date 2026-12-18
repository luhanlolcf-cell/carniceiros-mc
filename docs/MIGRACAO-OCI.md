# Passo a passo — migrar 100% o Site Carniceiros MC para a OCI

Objetivo: o app (páginas, API, banco, arquivos, WhatsApp e e-mail) passar a rodar nas duas
máquinas da OCI, atendendo pelo domínio `carniceirosmotoclube.com.br` da Locaweb.
O Site no Qoder Sites foi **descontinuado em 18/12/2026**: toda edição (app, funções, schema, dados)
agora acontece aqui na OCI, e o draft do Sites fica só como cópia morta que ninguém publica.

## Papel das duas máquinas

| Apelido SSH | IP público | IP privado | O que faz |
|---|---|---|---|
| `oci-app` (instância CARNICEIROS-APP) | 129.153.234.0 | 10.0.0.204 | **Entrada pública**: serve as páginas e repassa API/arquivos para a outra |
| `oci-free` (instância vm-ubuntu-free) | 157.151.245.36 | 10.0.0.50 | **Motor**: backend Node, Postgres, Redis, Evolution/WhatsApp |

Para leigos: a VM nova é a **frente da loja** (vitrine e caixa). A antiga é o **depósito e a
cozinha**. Ninguém da rua entra no depósito — só pela porta dos fundos interna.

---

## Fase 0 — Estado de partida (já concluído, só conferir)

- [x] Backend portado para Node roda em `oci-free` no container `carne-app` (127.0.0.1:8787).
- [x] Suíte de testes: **752 PASS / 0 FAIL** contra o Postgres real da caixa.
- [x] Schema `app` criado (22 tabelas); o teste usa o schema separado `apitest`.
- [x] 20 membros reais + 24 arquivos do bucket (≈5 MB) já importados.
- [x] Dono correto configurado: `OWNER_ID=01a1c283-bf99-7bbc-9ae7-eccf1919e6a2`.
- [x] Admin da caixa criado e login comprovado (senha só em `~/carne-app/secrets/admin.txt`, 0600).
- [x] Backup noturno no crontab: `17 3 * * * /home/ubuntu/carne-app/backup-db.sh` → `~/backups/`.
- [x] Rota de ponte (`/api/bridge/dump`) usada na carga inicial e **removida em 18/12** — o Sites
      foi descontinuado, então nada mais precisa exportar o banco por HTTP.
- [x] Caddy 2.11.9 instalado em `oci-app` servindo o bundle novo (`/` → 200 por dentro).

**Quem:** eu. **Como conferir:** `ssh oci-free 'docker ps'` e `ssh oci-app 'systemctl is-active caddy'`.

---

## Fase 1 — Abrir o portão da OCI (5 min, você)

O bloqueio hoje é um só: o *security list* do subnet só libera SSH. As duas VMs já se enxergam
pela porta 22, então uma regra resolve o acesso público **e** a ponte interna.

1. OCI Console → **Networking → VCN → Subnet → Security Lists → Add Ingress Rules**.
2. Adicionar:
   - `TCP` | destino `0.0.0.0/0` | porta `80` | description `HTTP`
   - `TCP` | destino `0.0.0.0/0` | porta `443` | description `HTTPS`
3. Salvar (não precisa reiniciar nada).

**Verificação (eu):** `curl http://129.153.234.0/` → 200 e
`ssh oci-app 'curl -s -o /dev/null -w "%{http_code}" http://10.0.0.50/'` → 200.

---

## Fase 2 — Levar os dados do Sites para a OCI (concluída em 17/12; ponte desligada em 18/12)

**Como foi feito** (registro histórico — a rota, o script e a chave não existem mais):

1. A caixa gerou `BRIDGE_KEY` em `~/carne-app/bridge.key`; o valor foi colado no painel pelo
   clipboard e **nunca passou por chat**.
2. Publicamos o draft do Sites com a rota `/api/bridge/dump` e o `pull-from-sites.mjs` puxou as
   ~385 linhas (`--dry-run` → carga → `--include-users`).
3. Conferimos contagem por tabela: `members 20 · meetings 1 · pauta_items 6 · attendance 20 ·
   events 17 · event_rsvp 46 · mensalidade 230 · contas 2 · conta_notas 3 · estoque 29 ·
   flyers 15 · ai_coordination 14 · reminders 2`.

**Porta fechada:** o Sites foi descontinuado, então a rota exportadora foi **removida do código** e
o `pull-from-sites.mjs` deletado. As contas vieram **sem senha** por desenho, e cada membro redefine
pelo fluxo de convite (e-mail/WhatsApp = ação externa, autorizada na hora).

---

## Fase 3 — Arquivos do bucket (eu)

A ponte só move linhas de banco, não move arquivos. Passo a passo:

1. Listar objetos no Sites (`list_storage_objects`) e baixar os que faltam para a máquina local
   (`download_storage_file` — os bytes não entram na conversa).
2. `scp` para `oci-free:~/carne-app/.mig/app` e rodar `import-storage.mjs` (o tipo real vem dos
   bytes: um `.bin` pode ser PDF ou JPEG).
3. Conferir: `importados: N objetos, X MB` e abrir um comprovante pelo app.

---

## Fase 4 — Entrar pelo domínio com HTTPS (eu, depois das Fases 1 e 5)

1. Trocar o bloco `:80` do `/etc/caddy/Caddyfile` da `oci-app` por:
   `carniceirosmotoclube.com.br, www.carniceirosmotoclube.com.br { ... }`
   (mantendo `@api path /functions/* /storage/*` → `reverse_proxy 10.0.0.50`).
2. `caddy validate` + `systemctl reload caddy` → certificado Let's Encrypt sai sozinho.
3. Testar pelo domínio: abrir `https://carniceirosmotoclube.com.br`, logar com o admin da caixa,
   conferir o cookie `__Host-app_auth.session` e chamar Painel, Agenda, Contas, Estoque, Fiado.

**Por que o mesmo domínio é obrigatório:** o crachá de login (`__Host-...`) só vale quando página
e API são o mesmo endereço. Frontend em um host e API em outro = ninguém consegue entrar.

---

## Fase 5 — DNS na Locaweb (você)

| Registro | Tipo | Valor |
|---|---|---|
| `@` | A | `129.153.234.0` |
| `www` | A | `129.153.234.0` |
| `api` | A | `157.151.245.36` |

TTL curto (300 s) ajuda a conferir rápido. A propagação costuma levar de minutos a algumas horas.

**Verificação (eu):** consulta DoH em `dns.google/resolve` para os três nomes.
Atenção: `nslookup` local engana nesta máquina (responde `fe80::1`) — não vale como prova.

---

## Fase 6 — WhatsApp/Evolution (só depois de tudo acima, com sua autorização)

Só **um** lado pode segurar a sessão do WhatsApp. Enquanto os dois ficam ligados, a Baileys da VM
derruba a da OCI com `conflict type=replaced` — por isso a `evolution-api` da OCI está parada hoje.

1. **Você:** cria o Secret `EVO_BASE_URL` = `https://api.carniceirosmotoclube.com.br` no painel.
2. **Eu:** publico declarando esse Secret (gate L3 re-executado antes).
3. **Eu:** na VM Debian — parar o ngrok e o container `evolution-api` da VM.
4. **Eu:** na OCI — `docker compose up -d evolution-api` e confirmar `connectionStatus=open`.
5. **Você autoriza:** um envio real de teste no grupo (panfleto ou alerta) e conferência na caixa.
6. Desligar o ngrok de vez e remover o túnel da VM Debian.

---

## Fase 7 — Celulares apontando para a OCI (eu + você)

1. **Android:** rebuild do APK (Capacitor) com `server.url` = `https://carniceirosmotoclube.com.br`,
   assinar, instalar em um aparelho real e testar login + envio de comprovante.
2. **iPhone:** editar o Atalho para o endereço novo (o atalho atual ainda chama o host do Sites).
3. Confirmar `manifest.json` e `sw.js` servindo pelo domínio (PWA continua instalável pelo "Meu perfil").

---

## Fase 8 — Fechar o cerco (eu)

- [ ] Sites marcado como espelho: nenhuma escrita de produção feita nele durante a janela.
- [x] Sites desligado como fonte: a rota da ponte foi removida e o `pull-from-sites.mjs` deletado
      (18/12). Nenhuma sincronização periódica — a OCI é a única dona dos dados.
- [ ] Backup **fora** da OCI: copiar `~/backups/*.sql.gz` para outro lugar (a caixa ser o único
      cópia é risco de perder tudo junto).
- [ ] Desligar os serviços da VM Debian depois de 7 dias de OCI estável.
- [ ] Registrar no memória do projeto: IPs, senhas em arquivos 0600, nada de segredo em chat.

---

## Ordem resumida e quem faz

| # | Passo | Quem | Bloqueia |
|---|---|---|---|
| 1 | Security list 80/443 | você | Fases 4, 6 |
| 2 | ~~Colar `BRIDGE_KEY` no painel~~ ponte removida em 18/12 | — | — |
| 3 | Publicar + puxar as ~385 linhas | eu | Fase 4 |
| 4 | Importar arquivos que faltam | eu | Fase 4 |
| 5 | Registros A na Locaweb | você | Fase 4 |
| 6 | HTTPS no domínio + teste de login | eu | Fase 7 |
| 7 | `EVO_BASE_URL` + cut-over do WhatsApp | você autoriza | Fase 8 |
| 8 | APK + Atalho do iPhone | eu | fim |

**Regra permanente desta migração:** nenhum segredo (chave da ponte, senha do banco, senha do
admin, `EVO_API_KEY`, token do ngrok) entra em chat, argumento de comando ou log. Eles vivem em
arquivos `0600` nas máquinas e nos Secrets do painel.
