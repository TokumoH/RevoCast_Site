# scripts/devsecops

| Campo | Valor |
|---|---|
| Id | DIR-scripts-devsecops |
| Título | scripts/devsecops |
| Tipo | infraestrutura (verificações de segurança e qualidade) |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH · Claude Code (execução) |
| Status | ativo |
| Commits | commit da [VER-002](../../docs/verificacoes/VER-002-devsecops-e-base-de-testes.md) |
| Arquivos | 10 (listados em "Onde") |

## Propósito

Verificações automáticas rodadas antes de cada `git push` (e à mão, pelo `npm run`). Elas barram vazamento de
segredos, endpoints serverless sem controle, dados sensíveis no navegador e dependências vulneráveis.

## Origem

Pedido do usuário (CORE DevSecOps: `pre-push`, `rpc:grants-check`, `data-api:check`, `check-deps-audit`,
`check-doc-secrets`). Os nomes vêm de projetos com banco de dados (RPC e Data API do Supabase). Este site não tem
banco, então cada verificação foi adaptada à superfície real dele; veja a [VER-002](../../docs/verificacoes/VER-002-devsecops-e-base-de-testes.md).

## Organização

- Um arquivo `.mjs` por verificação, com o mesmo nome do script npm.
- Cada verificação exporta funções puras (testadas) e um `run()`; só executa quando chamada direto pelo Node (`isMain`).
- `lib.mjs` concentra o que é comum (listar arquivos pelo Git, ler texto, relatório padronizado, saída com erro).
- Sem dependências externas: só módulos nativos do Node.

## Por que esta organização

GRASP Pure Fabrication: a lógica de verificação não pertence a nenhum domínio do site, então fica numa fabricação
própria, fora de `src/`, e nenhum domínio depende dela. Funções puras separadas do `run()` deixam testar cada regra sem
tocar no disco nem na rede.

## Por que não outras organizações

| Opção | Motivo de descarte |
|---|---|
| Ferramentas prontas (gitleaks, husky, eslint-plugin-security) | mais dependências e binários no build; não conhecem as regras do projeto (códigos de votação, concessões de `api/`) |
| Um único script com todas as regras | um erro num ponto derruba tudo; não dá para rodar uma verificação isolada |
| Scripts em `bash` | não rodam no Windows e são difíceis de testar |

## Onde

| Arquivo | O que contém |
|---|---|
| [lib.mjs](lib.mjs) | utilitários comuns: `listRepoFiles`, `readText`, `stripComments`, `findCalls`, `report` (reprova se nada foi lido), `main` |
| [check-doc-secrets.mjs](check-doc-secrets.mjs) | credenciais conhecidas, variáveis de segredo preenchidas, lista de códigos de votação, `.env`/`private/` versionados; com `--range`, as linhas adicionadas nos commits enviados |
| [rpc-grants-check.mjs](rpc-grants-check.mjs) | compara cada função de `api/` (menos `_*`, `.d.ts` e não-código) com a concessão em `rpc-grants.json` |
| [rpc-grants.json](rpc-grants.json) | manifesto de concessões: rota, métodos, acesso, variáveis de ambiente e motivo |
| [data-api-check.mjs](data-api-check.mjs) | variáveis de ambiente no navegador e no `vite.config`, hosts consultados, http inseguro, sinks de XSS, SQL interpolado, formato dos hashes da votação, `.gitignore` (via `git check-ignore`) |
| [check-deps-audit.mjs](check-deps-audit.mjs) | `npm audit`: reprova altas e críticas; falha se o registro não responder |
| [pre-push.mjs](pre-push.mjs) | roda as 7 etapas em ordem e mostra o resumo; no modo hook, antes confere o escopo do push e passa os intervalos de commits ao `check-doc-secrets` |
| [install-hooks.mjs](install-hooks.mjs) | ativa o hook versionado em [.githooks/](../../.githooks/README.md) (`core.hooksPath`); não troca outro `core.hooksPath` sem `--force` e avisa hooks existentes em `.git/hooks` |
| [devsecops.test.mjs](devsecops.test.mjs) | testes das regras (inclui teste de integração: o próprio repositório tem que passar) |
| README.md | este arquivo |

## Lógica

```mermaid
flowchart LR
  push[git push] --> hook[.githooks/pre-push] --> pp[pre-push.mjs]
  pp --> s1[check-doc-secrets] --> s2[rpc:grants-check] --> s3[data-api:check]
  s3 --> s4[typecheck] --> s5[test] --> s6[build] --> s7[check-deps-audit]
  s7 --> r{alguma falhou?}
  r -- sim --> x[push bloqueado + lista]
  r -- não --> ok[push segue]
```

Todas as etapas rodam mesmo quando uma falha, para mostrar todos os problemas de uma vez.

**Modo hook** (`git push` com o hook ativo): typecheck, testes e build rodam sobre o disco, então o push só passa se o
disco for exatamente o que vai ser enviado. A etapa extra `push-scope` exige a pasta de trabalho limpa e que cada
branch enviada seja o `HEAD` (uma tag só tem o histórico varrido). Além disso, o `check-doc-secrets` varre as linhas
adicionadas em cada commit enviado, inclusive o que um merge trouxe: `remoto..local` para ref existente; para ref nova,
o que ainda não está em nenhuma branch **do remoto de destino** (um commit que só existe num fork privado conta como
inédito); para push direto a uma URL, todo o histórico alcançável. Um segredo commitado e apagado num commit seguinte
continua bloqueando o push até o histórico ser reescrito. Push que só apaga refs não roda nada.

| Regra | Verificação | O que barra |
|---|---|---|
| `google-api-key`, `github-token`, `aws-access-key`, `private-key`, `slack-token`, `stripe-live-key`, `llm-api-key`, `jwt`, `bearer-token`, `url-credentials` (qualquer esquema: http, postgres, mongodb…) | check-doc-secrets | credencial em texto puro em qualquer arquivo que pode ir para o Git |
| `secret-assignment` | check-doc-secrets | `NOME_KEY=valor` preenchido em `.env`/shell/lista; em código (`const apiKey: string = "…"`, camelCase ou snake_case) e YAML/JSON/objeto (`api_key: "…"`) só valor entre aspas com cara de token (16+ caracteres, letras e dígitos) ou senha com espaço. Só placeholders exatos passam (veja abaixo) |
| `vote-code-list` | check-doc-secrets | 5 ou mais códigos `RV-XXXX-XXXX` distintos num arquivo, sem diferenciar maiúsculas (a lista fica em `private/`). Até 4 por arquivo passam como exemplo |
| `forbidden-file` | check-doc-secrets | qualquer `.env*` (`.env`, `.env.local`, `.envrc`…; menos `.env.example`) ou `private/` versionados à força |
| `missing-grant`, `stale-grant`, `unsupported-language` | rpc:grants-check | função em `api/` sem concessão, ou concessão de arquivo que não existe; função em Python/Go/Ruby (barreira definitiva: converter para TS ou estender esta verificação) |
| `no-method-guard`, `method-not-granted`, `method-not-implemented`, `no-allow-header` | rpc:grants-check | métodos HTTP diferentes do concedido; 405 sem `Allow` |
| `env-not-granted`, `secret-echo` | rpc:grants-check | variável de ambiente não declarada (inclui apelido `env = process.env` e desestruturação); variável com segredo dentro de `respond`/`console.*`/`.end`/`.json`/`.send`/`.write`, mesmo em várias linhas |
| `cors-wildcard`, `error-detail-leak` | rpc:grants-check | CORS `*` (em `setHeader` ou objeto); `error.message`, `stack`, `${error}` ou `{ error: err }` enviado ao cliente |
| `client-process-env`, `client-env-not-exposed`, `client-secret-env`, `bundle-env-leak` | data-api:check | segredo ou variável de servidor no bundle (`import.meta.env.X`, `['X']` ou desestruturado; `define`/`envPrefix`/`loadEnv(…, "")` no `vite.config`) |
| `host-not-allowed`, `host-dynamic`, `insecure-url` | data-api:check | no servidor, qualquer URL literal fora de `ALLOWED_FETCH_HOSTS`; no navegador, URL literal absoluta (inclusive `//host`) nos argumentos de `fetch`, `new URL`, `new Request`, `sendBeacon`, `WebSocket`, `EventSource` (`window.open` é navegação, não consulta); `http://` (o log mostra só o host) |
| `xss-sink`, `sql-interpolation` | data-api:check | `dangerouslySetInnerHTML`, `innerHTML =`/`+=`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, `setTimeout("…")`; SQL com `${}` na forma de instrução (`SELECT … FROM`, `INSERT INTO`, `UPDATE x SET`, `DELETE FROM`) |
| `env-example-value`, `vote-hashes-*`, `public-vote-code`, `gitignore` | data-api:check | exemplo com segredo; arquivo de hashes com formato inválido; código em `public/`; `private/vote-codes.txt`, `.env` ou `.env.local` não ignorados pelo Git |
| `vuln-critical`, `vuln-high`, `audit-unavailable` | check-deps-audit | dependência vulnerável; auditoria sem resposta |
| `nothing-checked` | check-doc-secrets, data-api:check | nenhum arquivo lido (ex.: filtro quebrado): reprova em vez de dizer "nenhum problema" |
| `push-scope` | pre-push (modo hook) | pasta suja ou branch enviada diferente do `HEAD` (tags não precisam) |

**Placeholders aceitos** (valores que não contam como segredo): `<qualquer coisa>`, `[QUALQUER-COISA]`, `${VAR}`,
`$VAR`, `$(comando)`, `example`, `exemplo`, `changeme`, `xxx…`, `***`, `...`, `your-api-key`/`sua-chave`/`seu-token`
(com `-` ou `_`, opcionalmente `-aqui`/`-here`), `process.env.NOME` e `import.meta.env.NOME`. Em URL, senha `[…]`,
`<…>` ou `$VAR` (como no modelo de conexão do Supabase). `your_youtube_api_key` **não** é aceito: use
`YOUTUBE_API_KEY=` vazio ou `<sua-chave>`.

Linha com exemplo proposital parecido com segredo: acrescente na mesma linha o marcador com o nome da regra liberada,
por exemplo `devsecops:allow-secret:google-api-key`. Só aquela regra é liberada naquela linha.

## Exemplo

Criar um endpoint novo `api/contato.ts` que aceita `POST`:

1. `npm run rpc:grants-check` → `✖ [missing-grant] api/contato.ts — endpoint sem concessão…`
2. Acrescente em `rpc-grants.json`: `"api/contato.ts": { "route": "/api/contato", "methods": ["POST"], "access": "public", "env": [], "reason": "…" }`.
3. No handler: `if (request.method !== "POST") { response.setHeader("Allow", "POST"); … 405 }`.
4. `npm run rpc:grants-check` → `✔ rpc:grants-check: nenhum problema (2 itens verificados).`

## Verificação

- Todos os arquivos da pasta estão em "Onde"; nenhum item listado é inexistente; links relativos conferidos.
- 123 testes em `devsecops.test.mjs`, incluindo a integração (o repositório atual passa nas três verificações locais),
  um repositório Git temporário (histórico, merge, outro remoto) e a execução por symlink.
- Simulação de ponta a ponta do hook num repositório descartável com remoto local (cenários na VER-002).
- Sabotagens registradas na [VER-002](../../docs/verificacoes/VER-002-devsecops-e-base-de-testes.md).

## Riscos

- As regras são análise estática por padrões: segredo em formato desconhecido, código ofuscado, URL vinda de variável
  no navegador, `XMLHttpRequest.open` ou parêntese dentro de string (que encurta o trecho analisado) podem passar.
  A remoção de comentários reconhece regex por heurística (regex logo depois de `)` é lido como divisão).
- O histórico só é varrido no modo hook, e só nos commits enviados; o histórico já publicado foi varrido uma vez
  (2026-11-26, sem achados), mas não é revarrido.
- `check-deps-audit` depende do registro npm (sem rede, reprova).
