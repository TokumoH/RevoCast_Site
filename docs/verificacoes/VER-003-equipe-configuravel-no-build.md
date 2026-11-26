# VER-003: integrantes da equipe configuráveis no build (variável da Vercel ou arquivo)

| Campo | Valor |
|---|---|
| Id | VER-003 |
| Título | Integrantes da página Equipe vindos de `TEAM_MEMBERS` (Vercel) ou de `members.json`, resolvidos no build |
| Gravidade | média (manutenção: cada mudança na equipe exigia editar código TypeScript) |
| Tipo | funcionalidade |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH (pedido) · Claude Code (execução autônoma) |
| Status de implementação | implementado |
| Commits | `ca40fb4` (implementação); `2c7fdfa` (levou junto a correção do `members.json`, veja Riscos); commit seguinte com as correções da revisão (`git log --format=%h -1 -- docs/verificacoes/VER-003-equipe-configuravel-no-build.md`) |
| Arquivos | `src/domains/team/{members-source.ts, members-source.test.ts, members.json, data.ts, data.test.ts}`, `vite-plugins/{team-members.ts, team-members.test.ts, README.md}`, `vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, `src/vite-env.d.ts`, `.env.example`, `README.md`, `docs/verificacoes/README.md` |

## Problema

Para adicionar, remover ou reordenar uma pessoa na página Equipe era preciso editar a lista `members` dentro de
`src/domains/team/data.ts`, copiando objetos TypeScript com `teamPhoto("…")`. O pedido do usuário foi: os cards devem
ser adicionados e reorganizados conforme as pessoas entram, que vêm das variáveis de ambiente da Vercel ou de outro
arquivo em tempo de compilação, sem alterar o código a cada pessoa.

O efeito era que qualquer mudança de equipe dependia de alguém que soubesse editar TypeScript. Um erro de sintaxe ali só
aparecia no build, com mensagem técnica.

## Era proposital?

Em parte. A lista no código veio do commit `a779ae4` ("adicionando pagia de equipe"), com instruções de "copie uma linha"
no comentário, ou seja, já se pensava em quem edita sem programar. A grade já se reorganizava sozinha (CSS flex com
`--cols` 4/3/2/1 e a última linha centralizada) e o selo "N integrantes" já usava `members.length`. Faltava só tirar os
dados do código. A parte visual não precisou mudar.

## Solução

1. **Domínio** (`src/domains/team/members-source.ts`, puro): `parseMembersText` aceita JSON em lista ou o formato de
   linha `Nome | Função | foto | frase | instagram`, valida cada integrante e junta todos os erros, com a posição de cada
   um. `resolveMembers` decide a origem: `TEAM_MEMBERS` preenchida substitui o arquivo; vazia, vale o arquivo.
2. **Build** (`vite-plugins/team-members.ts`): o plugin do Vite cria o módulo virtual `virtual:team-members`. Ele lê
   `TEAM_MEMBERS` por `loadEnv` (o `process.env` da Vercel e os `.env*` locais, só com prefixo `TEAM_`) ou
   `members.json`, valida, **derruba o build** se a lista for inválida e **avisa** quando uma foto local não existe (ou
   só difere em maiúsculas/minúsculas). No `npm run dev`, salvar o `members.json` invalida o módulo e recarrega a página.
3. **Dados** (`members.json`): os 10 integrantes de exemplo que estavam no código, no mesmo formato aceito pela variável.
4. **`data.ts`**: `members` vem do módulo virtual; foto local vira caminho de `public/images/team/` e link `https://`
   passa como está. `TeamPage` e `MemberCard` não mudaram.
5. **Docs**: seção "Página Equipe" do README reescrita com os dois formatos, `.env.example` com `TEAM_MEMBERS=` e
   README de `vite-plugins/`.

## Por que esta solução

- **Tempo de build, como pedido:** a lista entra no bundle já validada, sem requisição extra no navegador e sem tela
  vazia enquanto carrega.
- **Duas fontes com prioridade clara:** a variável permite trocar a equipe pelo painel da Vercel sem commit; o arquivo
  continua sendo o padrão versionado e revisável.
- **Falha no build em vez de página errada:** na Vercel, um deploy que falha não substitui o site no ar.
- **DDD + Pure Fabrication:** o que é um integrante válido é regra do domínio `team`, pura e testada sem Node. Ler
  variável e disco é responsabilidade do build e fica numa fabricação fora de `src/`.
- **Formato de linha:** digitar JSON numa caixa de texto do painel é fácil de errar; uma linha por pessoa é mais natural
  e as mensagens apontam a linha errada.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| `fetch("/team.json")` no navegador (arquivo em `public/`) | não é tempo de build; tela sem cards enquanto carrega; erro só aparece para o visitante |
| `import.meta.env.VITE_TEAM_MEMBERS` lido e analisado no navegador | sem validação no build: lista quebrada só aparece em produção; parser vai para o bundle |
| `define: { __TEAM__: process.env… }` no `vite.config` | o `data-api:check` barra esse padrão (é o caminho clássico para vazar segredo) e não valida |
| Uma variável por pessoa (`TEAM_MEMBER_1`, `TEAM_MEMBER_2`…) | renumerar para mudar a ordem; muitas variáveis no painel |
| CMS externo (Sanity, Notion) | serviço e credenciais novos para uma lista de 10 pessoas |
| Manter em `data.ts` | é o que o pedido quer eliminar |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [src/domains/team/members-source.ts](../../src/domains/team/members-source.ts) | 1–137 | novo: tipos, validação, formato de linha, prioridade variável × arquivo |
| [src/domains/team/members.json](../../src/domains/team/members.json) | 1–62 | novo: os 10 integrantes de exemplo (saíram do `data.ts`) |
| [src/domains/team/data.ts](../../src/domains/team/data.ts#L26-L37) | 2–3, 26–37 | `members` vem de `virtual:team-members`; mapeia a foto |
| [vite-plugins/team-members.ts](../../vite-plugins/team-members.ts) | 1–93 | novo: plugin do módulo virtual, recarga no dev |
| [vite.config.ts](../../vite.config.ts) | 3, 7 | registra o plugin |
| [src/vite-env.d.ts](../../src/vite-env.d.ts) | 3–7 | tipo do módulo virtual |
| [vitest.config.ts](../../vitest.config.ts#L11) | 11 | inclui `vite-plugins/**/*.test.ts` |
| [tsconfig.json](../../tsconfig.json#L22) | 22 | inclui `vite-plugins` |
| [.env.example](../../.env.example) | 4–6 | `TEAM_MEMBERS=` com explicação |
| [README.md](../../README.md#L292-L344) | 48–49, 67, 292–344 | tabela de edição, árvore, seção "Integrantes: sem mexer no código" |
| [src/domains/team/members-source.test.ts](../../src/domains/team/members-source.test.ts) | 1–162 | 46 testes |
| [src/domains/team/data.test.ts](../../src/domains/team/data.test.ts) | 1–33 | 3 testes (inclui as fotos padrão, nit 16a da VER-002) |
| [vite-plugins/team-members.test.ts](../../vite-plugins/team-members.test.ts) | 1–100 | 9 testes (inclui servidor de dev real) |
| [vite-plugins/README.md](../../vite-plugins/README.md) | — | novo |
| [docs/verificacoes/README.md](README.md) | — | VER-003 na tabela "Onde" |

## Lógica

Antes:

```
data.ts: export const members = [ { name, role, photo: teamPhoto("x.svg"), … }, … ]   ← editar código a cada pessoa
```

Depois:

```
build (Vercel ou npm run build)
  TEAM_MEMBERS preenchida? ── sim ──► parseMembersText(variável)
          │ não
          ▼
  members.json ─────────────────────► parseMembersText(arquivo)
                                            │
                       erros? ── sim ──► build falha: "Equipe inválida (…): linha 2: \"role\" (função) é obrigatório"
                                            │ não
                       foto local ausente? ─► aviso no log (página mostra espaço reservado)
                                            ▼
                         virtual:team-members ─► data.ts (foto → /images/team/…) ─► TeamPage
                                                                                    grade 4/3/2/1 colunas
                                                                                    selo "N integrantes"
```

## Exemplo

Build real com `TEAM_MEMBERS` no formato de linha (3 e 7 pessoas) e captura da página `#/equipe` (Playwright):

| Integrantes | Computador (1280 px) | Celular (390 px) | Selo |
|---|---|---|---|
| 10 (`members.json`, padrão) | 4 + 4 + 2 | 2 × 5 | "Equipe · 10 integrantes" |
| 3 (variável) | 3 numa linha | 2 + 1 | "Equipe · 3 integrantes" |
| 7 (variável) | 4 + 3 (última linha centralizada) | 2 + 2 + 2 + 1 | "Equipe · 7 integrantes" |

Lista inválida (`TEAM_MEMBERS=$'Sem Função\n | Edição | ../../segredo.jpg'`): o build sai com código 1 e
`Equipe inválida (variável TEAM_MEMBERS): linha 1: "role" (função) é obrigatório`. Foto inexistente: o build passa com o
aviso `foto não encontrada em public/images/team/ … Caio: caio.jpg`.

## Verificação

**Rodada 1: testes, builds reais, capturas e sabotagens**

- 228 testes passando (38 novos); `typecheck` sem erros novos (só os 2 já conhecidos de `useProjects.ts`, VER-001);
  `check-doc-secrets`, `rpc:grants-check` e `data-api:check` aprovados; build padrão com os 10 integrantes no bundle.
- Builds reais: a variável substituiu o arquivo ("Integrante 07" sumiu do bundle); a lista inválida derrubou o build;
  a foto ausente gerou aviso.
- Capturas (tabela do Exemplo) com a contagem de cards por linha medida no DOM.
- 10 sabotagens, todas pegas (o registro original dizia 12 por erro de contagem; corrigido na rodada 2):
  - prioridade da variável;
  - foto com pasta;
  - link `http://`;
  - comentário `#`;
  - lista parcial com erro;
  - campo desconhecido;
  - build que não falha;
  - aviso de foto invertido;
  - `addWatchFile` removido;
  - mapeamento da foto no `data.ts`.

  Duas delas (`http://` e lista parcial) passaram na primeira tentativa porque outra regra mascarava o efeito. Ganharam
  testes próprios e agora reprovam.

**Rodada 2: revisão independente (revisor recebeu só o código).** Requisito atendido e segurança sem achados (módulo
gerado com `JSON.stringify`, React escapa o texto, sem path traversal, `http://`, `data:` nem `javascript:` na foto).
3 should-fix e 4 nits:

| # | Achado | Gravidade | Tratamento |
|---|---|---|---|
| 1 | recarga do `members.json` no `npm run dev` não funcionava (`addWatchFile` não invalida módulo virtual); doc e teste afirmavam que sim | should-fix | `configureServer`: observa o arquivo, invalida o módulo e manda `full-reload`; teste com **servidor de dev real** do Vite (troca "Ana" por "Zoe" sem reiniciar) |
| 2 | `data.test.ts` quebrava com `TEAM_MEMBERS` no `.env.local` (o `skipIf` só olhava `process.env`) e travaria o `pre-push` | should-fix | `skipIf` usa `loadEnv` (mesma leitura do plugin); conferido com `.env.local` temporário: 47 passam, 1 pulado |
| 3 | testes fracos: limites, Instagram e caracteres da foto sabotados juntos passavam 38/38; `recusa foto` só contava erros | should-fix | testes de limite com números fixos, 201 integrantes, Instagram com `?`, `"`, espaço e 31 letras, foto com `\`, `:`, `%`, aspas, `?`, link sem host; mensagens conferidas |
| 4 | "12 sabotagens", mas a lista tinha 10 | nit (doc) | corrigido |
| 5 | `.env.local` expande `$VAR` (dotenv-expand): `$HOME` vira o caminho da máquina no bundle | nit | README: aspas simples ou `\$`; na Vercel o valor é cru |
| 6 | variável vale por ambiente (Production × Preview); valor de várias linhas no painel | nit (doc) | README explica e oferece JSON numa linha |
| 7 | `[Convidado] Ana \| …` lido como JSON; `\| \| \|` no fim dava erro; `https://` sem host aceito; foto com caixa diferente só avisava genérico | nit | formato de linha quando a 1ª linha tem `\|`; `\|` finais ignorados; link validado com `new URL` (protocolo https e domínio); aviso específico de maiúsculas/minúsculas. **Mantido como aviso** (não erro): o espaço reservado para foto ausente é o comportamento documentado desde `a779ae4` |

**Rodada 3: verificação das correções da rodada 2 (sem erro).**

- 248 testes passando (12 arquivos); typecheck com 0 erros (VER-001 já aplicada); verificadores aprovados.
- 14 sabotagens, todas pegas:
  - um limite por vez (nome, função, frase, foto, máximo de integrantes);
  - Instagram e caracteres da foto afrouxados;
  - link sem host;
  - linha com `[`;
  - `|` finais;
  - recarga no dev desligada;
  - aviso de maiúsculas desligado.

  Duas delas (limite da foto e link sem host) passaram na primeira tentativa: o teste usava a constante sabotada e o
  link testado falhava antes da checagem. Ganharam casos com números fixos e `https://x/a.jpg`.

## Riscos

- `TEAM_MEMBERS` é lida no build: mudar no painel só vale depois de um novo deploy (Redeploy na Vercel).
- `TEAM_MEMBERS` não é segredo e vai para o site público; o README avisa para não colocar dados pessoais além de nome,
  função, foto, frase e Instagram.
- A variável preenchida substitui o arquivo inteiro: quem editar `members.json` com a variável ativa não verá efeito.
  O comentário do módulo gerado diz a origem, mas o painel não avisa.
- Link `https://` de foto aponta para servidor de terceiros (pode sair do ar ou mudar); preferir arquivo em `public/images/team/`.
- **Incidente no `ca40fb4`:** o commit foi feito enquanto o revisor da rodada 2 testava a recarga no dev, e levou uma
  edição temporária dele (`"Integrante 01"` → `"Integrante ZZ"` no `members.json`). O revisor restaurou o arquivo, e a
  correção entrou no commit seguinte (`2c7fdfa`, da VER-001). Um deploy de preview da `v3` feito entre os dois teria
  mostrado "Integrante ZZ". Lição aplicada: não fazer commit enquanto um revisor pode mexer na pasta, e pedir aos
  revisores que trabalhem numa cópia.
- A recarga no dev foi testada pelo servidor do Vite (o módulo muda sem reiniciar); a mensagem `full-reload` ao
  navegador não foi conferida num navegador de verdade.
- ~~O `typecheck` (e o `pre-push`) continua reprovando pela VER-001~~: resolvido depois, com a VER-001 aplicada (`pre-push` 7 de 7).
