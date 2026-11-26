# VER-002 — Scripts DevSecOps, hook `pre-push` e base de testes

| Campo | Valor |
|---|---|
| Id | VER-002 |
| Título | Criar os scripts DevSecOps (`pre-push`, `rpc:grants-check`, `data-api:check`, `check-deps-audit`, `check-doc-secrets`) e a base de testes |
| Gravidade | alta (não havia nenhuma verificação automática de segurança nem teste) |
| Tipo | infraestrutura · segurança |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH (pedido) · Claude Code (execução autônoma) |
| Status de implementação | implementado |
| Commits | `629281a` (implementação, rodadas 1–3); `90ce698` (correções da rodada 4); commit seguinte com as correções da rodada 6 (`git log --format=%h -1 -- docs/verificacoes/VER-002-devsecops-e-base-de-testes.md`) |
| Arquivos | `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`, `README.md`, `vitest.config.ts`, `scripts/devsecops/*` (10), `.githooks/*` (2), `tests/*` (2), 7 arquivos `src/**/*.test.ts`, `scripts/README.md`, `docs/**` (5) |

## Problema

- O `package.json` só tinha `dev`, `build`, `preview`, `typecheck` e `vote-codes`. Nenhum dos scripts DevSecOps do
  CORE existia, e o projeto não tinha nenhum teste.
- Efeito: nada impedia publicar uma chave do YouTube num README (nem num commit apagado depois), um endpoint novo em `api/`
  sem restrição de método, um segredo com prefixo `VITE_` (que vai para o bundle público), a lista de códigos da votação
  em texto puro ou uma dependência vulnerável. Regressões na votação (reuso de código, contagem) só apareceriam na feira.

## Era proposital?

Não. Os 9 commits da branch `v3` não têm nenhum teste nem script de verificação; o README só documenta `typecheck`.
O site não tem banco de dados (os dados da votação ficam no `localStorage` e a única função serverless é
`api/episodes.ts`), por isso os nomes `rpc:grants-check` e `data-api:check`, herdados de projetos com Supabase,
foram adaptados à superfície real (veja "Por que esta solução").

## Solução

1. Cinco scripts npm em `scripts/devsecops/`, em Node puro (sem dependência nova). As regras estão detalhadas em
   [scripts/devsecops/README.md](../../scripts/devsecops/README.md).
   - `check-doc-secrets`: credenciais conhecidas, `NOME_KEY=valor` preenchido, 5+ códigos de votação num arquivo
     (com ou sem maiúsculas), `.env`/`private/` versionados; com `--range`, as linhas adicionadas nos commits enviados.
   - `rpc:grants-check`: toda função de `api/` precisa de concessão em `rpc-grants.json` (rota, métodos, acesso,
     variáveis de ambiente, motivo), e o código tem que bater com ela. Isso inclui segredo e `error` fora de respostas e
     logs, mesmo em chamadas de várias linhas, e ignora código comentado.
   - `data-api:check`: segredos fora do bundle (`src/`, `index.html`, `public/*.js`, `vite.config`); no servidor, toda
     URL literal de host aprovado; no navegador, as chamadas de rede só para hosts aprovados; sem `http://`, sinks de
     XSS nem SQL interpolado; formato do arquivo de hashes; `.gitignore` conferido com `git check-ignore`.
   - `check-deps-audit`: `npm audit`, reprova altas e críticas, avisa moderadas e baixas, reprova se o registro não responder.
   - `pre-push`: roda as 7 etapas (as 4 acima, `typecheck`, `test`, `build`) e mostra o resumo. No modo hook, exige
     pasta limpa e que a branch enviada seja o `HEAD` (tags só têm o histórico varrido), varre o histórico dos commits
     enviados (inclusive merges) comparando só com o remoto de destino, e não roda nada quando o push só apaga refs.
2. Hook versionado `.githooks/pre-push`, ativado por `npm run hooks:install` (opt-in).
3. Base de testes com Vitest 5.1.0 + jsdom 31.0.0 + Testing Library: 190 testes em 9 arquivos.
4. Pastas novas com README; `docs/verificacoes/` com modelo; README da raiz atualizado.

## Por que esta solução

- **Pure Fabrication**: verificação não é regra de nenhum domínio do podcast; fica em `scripts/devsecops/`, fora de
  `src/`, e nenhum domínio depende dela. `lib.mjs` concentra o que é comum (reuso).
- **Adaptação dos nomes ao que existe**: sem banco, o equivalente a "RPC" são as funções de `api/` (cada arquivo de
  código vira rota pública na Vercel), e o equivalente à "Data API" é o caminho dos dados entre navegador, função e
  YouTube, mais o arquivo público de hashes.
- **Verificar o que vai ser publicado, não só o disco**: typecheck, testes e build só valem para o push se o disco for o
  commit enviado (`push-scope`), e o histórico enviado é varrido, porque um segredo apagado num commit seguinte continua
  publicado.
- **Funções puras + `run()`**: cada regra é testada sem disco nem rede; `run()` só faz a leitura e o relatório.
- **Falha fechada**: sem Git, sem resposta do `npm audit` ou sem nenhum arquivo lido, a verificação reprova.
  Segurança não passa por omissão.
- **Testes ao lado do módulo** (coesão por domínio, DDD); só os de `api/` vão para `tests/`, porque a Vercel publicaria
  `api/*.test.ts` como rota.
- **Versões com mais de 14 dias** (vitest 5.1.0 de 02/11, jsdom 31.0.0 de 05/11), fixadas sem `^`. A mais nova
  (vitest 5.1.2, de 25/11) foi evitada por cautela de cadeia de suprimentos.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| gitleaks / trufflehog | binário externo no build; não conhece as regras do projeto (códigos `RV-`, concessões de `api/`) |
| husky + lint-staged | dependências extras só para apontar `core.hooksPath` |
| Instalar o hook no `prepare` (npm install) | mudaria a config do Git em CI e no build da Vercel sem pedir |
| Rodar as verificações num checkout temporário do commit enviado (em vez de exigir pasta limpa) | dobra o tempo do push (cópia + build) e complica com `node_modules`; exigir pasta limpa dá a mesma garantia |
| Jest | precisaria de Babel/ts-jest e de config duplicada; o Vitest reaproveita o `vite.config.ts` (alias `@`, plugin React) |
| happy-dom | já teve falhas de segurança graves (escape de VM em 2025); jsdom é o padrão mais auditado |
| `rpc:grants-check`/`data-api:check` como "não se aplica" | deixaria aberta a superfície que existe (função pública, bundle, hashes) |
| Refatorar `useVotings.ts` para extrair funções puras e testar | mexe em código de produção sem pedido; o hook foi testado inteiro com `renderHook` |
| Rodar o `vote-code.mjs` nos testes | ele grava em `public/vote-code-hashes.json` (caminho fixo) e trocaria o lote real |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [package.json](../../package.json#L6-L36) | 6–20, 25–36 | scripts `test`, `test:watch`, 5 DevSecOps, `hooks:install`; 4 devDependencies fixadas |
| [package-lock.json](../../package-lock.json) | — | dependências de teste (gerado com npm 11.6.2; ver Riscos) |
| [tsconfig.json](../../tsconfig.json#L22) | 22 | `include` com `tests` e `vitest.config.ts` |
| [.gitignore](../../.gitignore#L1-L11) | 1–2, 9–11 | `node_modules` sem barra (ignora também symlink); ignora `.vitest/` e `coverage/` |
| [README.md](../../README.md#L7-L35) | 9–35, 65–72 | requisitos de Node, comandos de teste e DevSecOps, árvore de pastas |
| [vitest.config.ts](../../vitest.config.ts) | 1–18 | config dos testes (Node por padrão, jsdom por arquivo) |
| [scripts/devsecops/lib.mjs](../../scripts/devsecops/lib.mjs) | 1–200 | utilitários comuns (lista pelo Git, comentários, chamadas multilinha, relatório) |
| [scripts/devsecops/check-doc-secrets.mjs](../../scripts/devsecops/check-doc-secrets.mjs) | 1–189 | verificação de segredos, incluindo o histórico enviado |
| [scripts/devsecops/rpc-grants-check.mjs](../../scripts/devsecops/rpc-grants-check.mjs) | 1–148 | verificação das concessões |
| [scripts/devsecops/rpc-grants.json](../../scripts/devsecops/rpc-grants.json) | 1–12 | concessão de `api/episodes.ts` (GET, público, `YOUTUBE_API_KEY`) |
| [scripts/devsecops/data-api-check.mjs](../../scripts/devsecops/data-api-check.mjs) | 1–220 | verificação do caminho dos dados |
| [scripts/devsecops/check-deps-audit.mjs](../../scripts/devsecops/check-deps-audit.mjs) | 1–47 | auditoria de dependências |
| [scripts/devsecops/pre-push.mjs](../../scripts/devsecops/pre-push.mjs) | 1–136 | orquestrador e modo hook |
| [scripts/devsecops/install-hooks.mjs](../../scripts/devsecops/install-hooks.mjs) | 1–39 | ativa `core.hooksPath` (não sobrescreve outro sem `--force`; avisa hooks em `.git/hooks`) |
| [scripts/devsecops/devsecops.test.mjs](../../scripts/devsecops/devsecops.test.mjs) | 1–499 | 123 testes das regras, incluindo integração, repositório Git temporário e execução por symlink |
| [.githooks/pre-push](../../.githooks/pre-push) | 1–10 | hook (repassa nome e URL do remoto; falha se não houver `npm` no PATH) |
| [tests/api-episodes.test.ts](../../tests/api-episodes.test.ts) | 1–110 | 10 testes da função serverless |
| [src/domains/voting/useVotings.test.ts](../../src/domains/voting/useVotings.test.ts) | 1–175 | 16 testes da votação |
| [src/domains/voting/audit.test.ts](../../src/domains/voting/audit.test.ts) | 1–35 | 5 testes da apuração |
| [src/domains/wordcloud/words.test.ts](../../src/domains/wordcloud/words.test.ts) | 1–75 | 12 testes de texto da nuvem |
| [src/domains/wordcloud/layout.test.ts](../../src/domains/wordcloud/layout.test.ts) | 1–73 | 5 testes de posicionamento |
| [src/domains/episodes/api.test.ts](../../src/domains/episodes/api.test.ts) | 1–77 | 9 testes do cliente da API |
| [src/shared/router/useHashRoute.test.ts](../../src/shared/router/useHashRoute.test.ts) | 1–36 | 7 testes de rota |
| [src/shared/config/images.test.ts](../../src/shared/config/images.test.ts) | 1–24 | 3 testes de caminhos de imagem |
| READMEs: [scripts/](../../scripts/README.md), [scripts/devsecops/](../../scripts/devsecops/README.md), [.githooks/](../../.githooks/README.md), [tests/](../../tests/README.md), [docs/](../README.md), [docs/verificacoes/](README.md) | — | novos |
| [_modelo-registro-de-correcao.md](_modelo-registro-de-correcao.md), [VER-001](VER-001-remover-useprojects-morto.md) | — | novos |

## Lógica

Antes:

```
git push ──────────────────────────────────────────────► GitHub → Vercel publica
           (nenhuma verificação; typecheck nunca rodado)
```

Depois (com `npm run hooks:install`):

```
git push ─(stdin: refs enviadas)→ .githooks/pre-push → pre-push.mjs --hook
   0 push-scope: pasta limpa e commit enviado = HEAD
   1 check-doc-secrets (+ histórico remoto..local)   2 rpc:grants-check   3 data-api:check
   4 typecheck   5 test (190)   6 build   7 check-deps-audit
   └─ qualquer ✖ → push bloqueado, com a lista de problemas
```

Cobertura dos testes por risco:

| Risco | Teste |
|---|---|
| Reuso de código de votação (inclusive entre votações e depois de excluir a votação) | `useVotings.test.ts` |
| Código em texto puro salvo no navegador | `useVotings.test.ts` |
| Site e `vote-code.mjs` calculando hashes diferentes | `useVotings.test.ts` (mesmo cálculo `sha256(trim().toUpperCase())`) |
| Apuração errada: empate, divisão por zero | `audit.test.ts` |
| Chave do YouTube vazando em erro; método errado; ordem dos episódios | `tests/api-episodes.test.ts` |
| Resposta malformada da API derrubando a seção | `episodes/api.test.ts` |
| Palavras sobrepostas ou fora da nuvem | `layout.test.ts` |
| Verificação que não lê nada passando como "sem problemas" | `devsecops.test.mjs` (relatório e integração) |

## Exemplo

Segredo commitado e apagado no commit seguinte (simulação real, cenário B abaixo):

- Antes: o push passaria e a chave ficaria pública no histórico do GitHub.
- Depois: `✖ [google-api-key] 8b560ae:README.md — chave de API do Google (ex.: YOUTUBE_API_KEY) em texto puro (no histórico: o commit 8b560ae publicaria isto mesmo que o arquivo atual esteja limpo)` e push bloqueado.

Estado real nesta data: `npm run pre-push` → 6 de 7 aprovadas; reprovado só em `typecheck`, pelos 2 erros já
existentes de `useProjects.ts` ([VER-001](VER-001-remover-useprojects-morto.md)). Na simulação com a VER-001 aplicada: 7 de 7.

## Verificação

**Rodada 1: testes, sabotagens e simulação (antes da revisão)**

| # | Sabotagem / simulação | Pego por | Resultado |
|---|---|---|---|
| 1 | `useVotings`: tirar a checagem de código usado | testes | 4 falhas ✔ |
| 2 | `audit`: tirar a proteção de divisão por zero | testes | 1 falha ✔ |
| 3 | `words`: tirar o `normalize("NFD")` | testes | 1 falha ✔ |
| 4 | `api/episodes`: aceitar qualquer método | testes + `rpc:grants-check` | falha nos dois ✔ |
| 5 | `episodes/api`: tirar o filtro `isApiEpisode` | testes | 2 falhas ✔ |
| 6 | `api/episodes`: tirar o `.reverse()` | testes | 1 falha ✔ |
| 7 | `youtube.ts`: miniatura com `http://` | `data-api:check` | `insecure-url` ✔ |
| 8 | `episodes/api`: `fetch` para host desconhecido | `data-api:check` | `host-not-allowed` ✔ |
| 9 | `.env.example` com chave preenchida | `check-doc-secrets` | `secret-assignment` ✔ |
| 10 | chave `AIza…` no README | `check-doc-secrets` | `google-api-key` ✔ |
| 11 | `.gitignore` sem `private/` | `data-api:check` | `gitignore` ✔ |
| 12 | arquivo novo com 5 códigos `RV-` | teste de integração | falha ✔ |

Erros que a rodada 1 achou no meu próprio código (corrigidos e com teste): `\s*` atravessando a quebra de linha;
`new URL("https://${host}")` sem erro; 5 códigos `RV-` literais no próprio teste; symlink quebrando com EISDIR; sem Git,
a verificação passava; `engines.node` mudaria o Node da Vercel (removido).

**Rodada 2: revisão independente (revisor recebeu só o código).** 16 achados, tratados assim:

| # | Achado | Gravidade | Tratamento |
|---|---|---|---|
| 1 | pre-push verificava o disco, não o que é enviado (segredo apagado só no disco ou em commit seguinte passava; outra branch) | should-fix | modo hook: `push-scope` (pasta limpa, commit = HEAD) + varredura do histórico enviado. Simulado (cenários A–D) |
| 2 | verificação passava com 0 arquivos lidos | should-fix | `report(minChecked)` → `nothing-checked`; teste |
| 3 | códigos em minúsculas não detectados | should-fix | flag `i` + normalização; teste |
| 4 | `rpc:grants-check` só olhava uma linha; apelido de `process.env`; CORS em objeto; guarda em comentário | should-fix | `stripComments`, `findCalls` multilinha, aliases e desestruturação, CORS com `:`; 7 testes |
| 5 | `data-api:check` prometia mais do que via (URL em variável, `//host`, 2º argumento, `sendBeacon`, `+=`, `insertAdjacentHTML`, `env['X']`) | should-fix | servidor: toda URL literal; navegador: argumentos das chamadas de rede; sinks e leituras novos; testes |
| 6 | `.gitignore` burlável com `!private/x` | should-fix | `git check-ignore --no-index`; teste com o repositório real |
| 7 | `secret-assignment`: falsos positivos (`NOME: texto`) e negativos (`const`, JSON, lista) | nit | `:` só com valor entre aspas com cara de token; `const`/JSON/lista cobertos; testes |
| 8 | `.env.example`: `""` e `# comentário` acusados; `export` não visto | nit | corrigido; teste |
| 9 | `api/_lib.ts`, `.d.ts`, `.json` exigiam concessão | nit | `isFunctionFile` (a Vercel não publica `_*`); teste |
| 10 | `vite.config` e `index.html` fora da verificação | nit | `checkBundleConfig`; `index.html` e `public/*.js` como cliente; teste |
| 11 | URL insegura impressa inteira (podia ter senha) | nit | log só com o host; teste |
| 12 | marcador liberava a linha inteira | nit | marcador precisa nomear a regra; teste |
| 13 | "8 arquivos de teste" (são 7) | nit (doc) | corrigido |
| 14 | requisito de Node impreciso | nit (doc) | "22.22.2+ ou 24.15+ (jsdom 31)" |
| 15 | comentário do `.vitest/` "não corresponde a pasta padrão" | nit (doc) | **mantido**: o Vitest 5 grava `.vitest/json/output.json` com `--reporter=json` (observado nesta sessão); só o comentário ficou mais preciso |
| 16 | hashes SHA-256 sem sal de códigos com 2^40 combinações: força bruta offline | já existia | registrado em Riscos; texto do `checkVoteHashes` diz que só confere formato |

Simulação de ponta a ponta do hook (repositório descartável com remoto local, VER-001 aplicada na cópia):

| Cenário | Resultado |
|---|---|
| A: commit com chave, apagada só no disco | bloqueado: `push-scope` (pasta suja) + histórico (`google-api-key` no commit) ✔ |
| B: chave commitada e removida em outro commit, pasta limpa | bloqueado pelo histórico ✔ |
| C: histórico reescrito sem a chave | aprovado 8/8, push chegou ao remoto ✔ |
| D: `git push origin outra` com outra branch no HEAD | bloqueado: "não é o HEAD atual" ✔ |

Histórico real do repositório varrido uma vez (158 blocos de diff de todos os commits): nenhum achado.

**Rodada 3: verificação das correções da revisão (sem erro).**

- 158 testes passando em 9 arquivos.
- As 12 sabotagens da rodada 1 foram repetidas no código novo e todas foram pegas. Mais 4 sabotagens novas também:
  - `String(error)` numa resposta de várias linhas;
  - `console.log(apiKey)` em várias linhas;
  - URL de outro host no servidor;
  - `define` com `process.env` no `vite.config`.
- `.gitignore` com `private/*` e `!private/vote-codes.txt` reprovou (acusado pelo `git check-ignore`).
- Sabotagem no filtro de arquivos do `lib.mjs`: a integração falhou (`nothing-checked`).
- `pre-push` real: 6 de 7 etapas aprovadas; só o `typecheck` reprovou, pelos 2 erros já conhecidos de `useProjects.ts` (VER-001).
- Links relativos conferidos.

**Rodada 4: segunda revisão independente (revisor novo, sem as conclusões anteriores).** Terminou depois do commit
`629281a`. Nenhum bloqueador; 7 should-fix e 10 nits, todos incorporados, menos 2 nits explicados abaixo:

| # | Achado | Gravidade | Tratamento |
|---|---|---|---|
| 1 | `stripComments` apagava código depois de `"*/*"` ou `"a //b"` dentro de string | should-fix | máquina de estados que pula strings, template literals (com `${}` aninhado) e regex; testes |
| 2 | `isMain` falhava (saía 0 sem verificar) quando chamado por symlink | should-fix | `realpath` dos dois lados (e sem diferença de maiúsculas no Windows); teste executa por symlink |
| 3 | branch nova: `--not --remotes` excluía commits que estavam em outro remoto (fork privado) | should-fix | hook repassa `"$@"`; intervalo `<sha>@new:<remoto>` → `--remotes=<remoto>/*`; push para URL → `@all`; teste com repositório real e simulação |
| 4 | segredo escrito na resolução de merge não aparecia no `git log -p` | should-fix | `--diff-merges=first-parent` e `--no-textconv`; teste com repositório real e simulação |
| 5 | tag em commit antigo bloqueada ("não é o HEAD") | should-fix | HEAD e pasta limpa só para branches; tag só tem histórico varrido; teste e simulação |
| 6 | `scanRange` e `run({hook})` sem teste (sabotagem `-p`→`--stat` passava) | should-fix | testes com repositório Git temporário e `run` com git/etapas injetados; a mesma sabotagem agora reprova 3 testes |
| 7 | `secret-assignment`: tipo anotado, camelCase, valor com espaço ou `#`, `Bearer`, `postgres://` passavam | should-fix | padrões novos (`bearer-token`, `url-credentials` para qualquer esquema, nomes em qualquer caixa no código, valor entre aspas); testes |
| 8 | só apagar branch remota rodava tudo (e barrava com pasta suja) | nit | sai com 0 sem rodar nada; teste e simulação |
| 9 | SHA remoto ausente: mensagem não dizia o que fazer | nit | mensagem sugere `git fetch`; teste |
| 10 | linha adicionada começando com `++ ` virava cabeçalho; caminho com aspas | nit | `+++` só é cabeçalho entre `---` e `@@`; aspas removidas; teste |
| 11 | placeholders por prefixo liberavam valor real (`example_real_key…`) | nit | placeholders exatos; teste |
| 12 | `window.open`/`new URL` (só análise) e texto `Delete ${name}?` acusados | nit | fora das chamadas de rede do navegador; SQL só com forma de instrução; testes |
| 13 | `api/*.py`, `.go`, `.rb` escapavam | nit | entram como função; acusam `unsupported-language` (revisão manual); teste |
| 14 | `node_modules/` com barra não ignora symlink | nit | `node_modules` sem barra; confirmado na simulação |
| 15 | `hooks:install` sobrescrevia `core.hooksPath` e desligava `.git/hooks` em silêncio; hook sem `npm` no PATH | nit | recusa sem `--force`, avisa hooks existentes; hook falha com mensagem se não houver `npm` |
| 16a | `images.test.ts` não cobre as fotos de `team/data.ts` | nit | **adiado para a VER-003**, que muda a origem dos integrantes e testa as fotos lá (teste de domínio fica no domínio) |
| 16b | `layout.test.ts` reimplementa constantes do layout | nit | **mantido**: exportar `GAP`/`INSET` só para teste mexeria em código de produção; registrado em Riscos |
| 17 | Node "24.15+" (o 25 fica de fora); `forbidden-file` não cobria `.envrc` | nit (doc) | "22.22.2+, 24.15+ ou 26+"; regra cobre todo `.env*` menos `.env.example` |

**Rodada 5: verificação das correções da rodada 4 (sem erro).**

- 175 testes passando em 9 arquivos; os 3 verificadores locais aprovados no repositório.
- 8 sabotagens novas, todas pegas:
  - `-p` trocado por `--stat`;
  - `--diff-merges` removido;
  - `--remotes=<remoto>` trocado por `--remotes`;
  - tag tratada como branch;
  - saída cedo do push que só apaga removida;
  - strings ignoradas no `stripComments`;
  - `isMain` sem `realpath`;
  - `+++` reconhecido fora do cabeçalho.
- Simulação de ponta a ponta com remotos `pub` e `priv`:

| Cenário | Resultado |
|---|---|
| A: segredo commitado, apagado só no disco | bloqueado (`push-scope` + histórico) ✔ |
| B: segredo removido em commit seguinte | bloqueado (histórico) ✔ |
| R3: branch já no remoto privado, push para o público | bloqueado (histórico) ✔ |
| R4: segredo na resolução de merge, apagado depois | bloqueado (histórico) ✔ |
| R5: tag anotada em commit antigo | aprovado ✔ |
| C: push limpo | aprovado ✔ |
| D: outra branch que não é o HEAD | bloqueado (`push-scope`) ✔ |
| R8: só apagar branch remota, pasta suja | aprovado sem rodar nada ✔ |
| `node_modules` symlink | ignorado ✔ |

**Rodada 6: revisão independente só do diff da rodada 4 (`629281a..90ce698`).** Nenhum bloqueador; 4 should-fix e
6 nits, todos tratados:

| # | Achado | Gravidade | Tratamento |
|---|---|---|---|
| 1 | `git push origin refs/tags/x:refs/heads/y` atualizava uma branch sem as regras de branch (filtro olhava só a ref local) | should-fix | é tag só se for tag nos dois lados; teste e simulação (bloqueado) |
| 2 | stdin ilegível ou vazio aprovava sem verificar nada | should-fix | falha de leitura ou stdin vazio reprova; sair cedo só quando há linhas e todas são remoções; teste |
| 3 | tirar `new URL` das chamadas de rede abria falso negativo (`const u = new URL("https://evil…"); fetch(u)`) | should-fix | `new URL` voltou (`new URL(caminho, base)` relativo nunca foi acusado); teste |
| 4 | falsos positivos novos: senha de exemplo do Supabase (`[YOUR-PASSWORD]`), `Bearer SEU_TOKEN`, `cacheKey`/`storageKey`/`turkeyId`, `"$(gh auth token)"`, frase sem dígito | should-fix | `url-credentials` ignora `[…]`, `<…>`, `$VAR`; Bearer exige letra e dígito e recusa MAIÚSCULAS_COM_SUBLINHADO e `process.env`; nome em código precisa terminar em key/token/secret/password, com lista de exclusão; `$(…)` e `[…]` são placeholders; frase com espaço só conta com dígito; 12 testes. Formatos aceitos documentados no README das regras |
| n1 | reinstalar o hook dava aviso falso | nit | pasta padrão via `--git-common-dir`; sem aviso quando já é `.githooks`; simulado |
| n2 | `UPDATE public.users SET … ${n}` e `UPDATE ${t} SET` passavam | nit | `UPDATE … SET` em qualquer forma; 2 testes |
| n3 | testes de `${}` aninhado e escape em template passavam com o código quebrado | nit | casos novos; as duas sabotagens agora reprovam |
| n4 | em JSX, `</a>` era lido como regex | nit | `<` e `>` fora da heurística; teste. Regex logo depois de `)` continua como limite (Riscos) |
| n5 | `unsupported-language` sem liberação, mas a doc falava em "revisão manual" | nit | documentado como barreira definitiva (converter para TS ou estender a verificação) |
| n6 | remoto com `/` no nome cai em `@all`; `--remotes=a/*` também casa `a/b` | nit | mantido (lado conservador ou caso exótico); registrado em Riscos |

**Rodada 7: verificação das correções da rodada 6 (sem erro).**

- 190 testes passando em 9 arquivos; os 3 verificadores locais aprovados.
- 16 sabotagens, todas pegas: cada correção desfeita reprova pelo menos um teste. Duas guardas que no começo eram
  redundantes (Bearer em maiúsculas, `$(…)`) ganharam caso próprio; a do `${}` aninhado ganhou um caso com crase
  dentro de string em `${…}`.
- Simulação: tag enviada para branch com pasta suja foi bloqueada; tag comum em commit antigo foi aprovada; reinstalar
  o hook não deu aviso.

## Riscos

- **`pre-push` reprova hoje no `typecheck`**, por causa de `useProjects.ts`; a remoção foi bloqueada pelo classificador
  de permissões desta sessão e ficou como proposta na [VER-001](VER-001-remover-useprojects-morto.md). Até ela ser aplicada,
  quem ativar o hook não consegue dar push (ou precisa de `--no-verify`, o que não é recomendado).
- **Códigos de votação adivinháveis (já existia):** `public/vote-code-hashes.json` é público e guarda SHA-256 sem sal de
  códigos com 32^8 = 2^40 combinações; uma GPU testa isso em minutos e recupera os códigos válidos. Sal no cliente não
  resolve (ele ficaria público); as saídas são códigos mais longos (ex.: 12+ caracteres) ou validação no servidor.
  Sugerido como tarefa separada; aceitável só para a feira presencial supervisionada que o README descreve.
- **Bug do npm 10.9**: `npm install` do vitest 5 falha com `Cannot read properties of null (reading 'edgesOut')`. O lockfile
  foi gerado com `npx npm@11.6.2` e o `npm ci` do npm 10.9 instala sem erro a partir dele. Para mudar dependências de teste, use npm 11.
- **Requisito de Node**: testes e `pre-push` exigem Node 22.22.2+ ou 24.15+ (jsdom 31). O build da Vercel não muda.
- Paridade de hash com `scripts/vote-code.mjs`: o teste reimplementa o cálculo; se alguém mudar só o script, o teste não
  percebe. Solução futura: o script exportar `hashCode` e só executar a ação quando chamado direto.
- Achado fora do escopo (não alterado): em `useVotings.ts`, se **um** projeto salvo falhar na validação, `readStore` descarta
  todas as votações, e a próxima gravação sobrescreve o `localStorage` (perde votos e códigos usados). Sugerido como tarefa separada.
- Análise estática por padrões: segredo em formato desconhecido, código ofuscado, URL vinda de variável no navegador
  ou parêntese dentro de string podem passar.
- O modo hook exige pasta limpa: arquivos novos fora do `.gitignore` bloqueiam o push até serem commitados ou ignorados.
- Não há CI no GitHub repetindo as verificações; `--no-verify` pula o hook.
- O aviso do Vite sobre `__dirname` em `vite.config.ts` (código já existente) aparece ao rodar os testes; é só aviso.
- `stripComments` detecta regex por heurística (o caractere antes da barra); uma divisão em posição estranha pode ser
  lida como regex e esconder o resto da linha. `XMLHttpRequest.open` não é seguido pelo `data-api:check`.
- `layout.test.ts` repete as constantes do layout (55px por letra, `GAP` 12, margens 16/44/14): se o layout mudar, o
  teste precisa ser ajustado junto.
- Quando o hook não está instalado (ex.: neste ambiente de sessão), o push não passa por nenhuma verificação local.
- Remoto com `/` no nome cai na varredura do histórico inteiro (mais lenta, não menos segura); `--remotes=a/*` também
  casa refs de um remoto chamado `a/b`, o que poderia excluir commits por engano (caso exótico).
