# VER-004 — Dado salvo parcialmente corrompido não apaga mais as votações nem os códigos usados

| Campo | Valor |
|---|---|
| Id | VER-004 |
| Título | `readStore` descarta só o item inválido, preserva os códigos usados e guarda cópia do original |
| Gravidade | alta (perda de toda a apuração e reabertura de códigos já usados) |
| Tipo | correção |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH (pedido) · Claude Code (execução autônoma) |
| Status de implementação | implementado |
| Commits | commit que adiciona este arquivo (`git log --format=%h -1 -- docs/verificacoes/VER-004-readstore-sem-perda-de-votacoes.md`) |
| Arquivos | `src/domains/voting/votingStore.ts` (novo), `src/domains/voting/votingStore.test.ts` (novo), `src/domains/voting/useVotings.ts`, `src/domains/voting/useVotings.test.ts`, `README.md`, `docs/verificacoes/README.md`, `docs/verificacoes/VER-002-devsecops-e-base-de-testes.md` |

## Problema

Em `useVotings.ts`, `readStore()` só aceitava o formato atual se **todas** as votações passassem na validação
(`candidate.votings.every(isVoting)`), e uma votação só passava se **todos** os seus projetos fossem válidos. Bastava
um projeto com `votes: -1` (ou `NaN`, ou um campo faltando, por edição manual, extensão do navegador ou gravação
interrompida) para o código cair no ramo da migração antiga, que não acha a chave antiga e devolve `{ votings: [], usedCodes: [] }`.

Efeito, em sequência:

1. A página de votação abre vazia (as votações somem da tela).
2. Na primeira ação da organização (criar votação, adicionar projeto, votar), `persistStore` grava a lista vazia por
   cima da chave `revocast:voting:sessions:v2`. **Todas** as votações e votos se perdem.
3. A lista global de códigos consumidos também é zerada: **códigos já usados voltam a votar**.

Texto corrompido (JSON ilegível) tinha o mesmo destino pelo `catch`. Achado registrado como risco na VER-002 (revisão independente).

## Era proposital?

Não. `readStore` nasceu inteiro no commit `a779ae4` ("adicionando pagia de equipe") e nunca foi alterado. O próprio
código mostra a intenção oposta: o ramo do formato intermediário já filtra item a item (`parsed.filter(isVoting)`), e o
comentário da migração diz "sem perder seus votos/códigos consumidos". O README afirma que os códigos consumidos
"não podem ser reutilizados", e o bug quebrava isso.

## Solução

1. **`src/domains/voting/votingStore.ts`** (novo, função pura `parseVotingStore`):
   - Valida item a item: projeto inválido sai sozinho; votação sem id/título/data/lista de projetos sai sozinha.
   - **A lista de códigos usados é sempre preservada** (filtra o que não é texto e tira repetidos).
   - Qualquer objeto na chave atual é tratado como formato atual: **nunca** cai na migração antiga.
   - JSON ilegível: as votações não são recuperáveis, mas os **hashes SHA-256** dos códigos usados (64 caracteres
     hexadecimais) são extraídos do texto e continuam bloqueados.
   - Informa se houve descarte (`needsBackup`) e se o formato precisa ser regravado (`migrated`).
2. **`useVotings.ts`**:
   - `readStore` passa a só acessar o `localStorage`.
   - Antes de gravar a versão limpa, guarda o texto original em `revocast:voting:sessions:v2:backup:<data ISO>` e avisa
     no console.
   - Sem espaço para a cópia, não sobrescreve o original ao abrir a página.
   - Grava a versão limpa na primeira leitura, para não criar uma cópia a cada recarga.
3. **README**: parágrafo "Dados salvos com problema" na votação.

## Por que esta solução

- **Ataca a causa:** o problema era a validação "tudo ou nada" com fuga para a migração. A validação item a item
  preserva o máximo de dados, e a lista de códigos, que é o que garante o uso único, nunca é descartada.
- **Falha para o lado seguro:** na recuperação de JSON ilegível, bloquear um hash a mais é inofensivo, porque um hash
  que não é de código válido nunca vota. Deixar um código usado votar de novo, não.
- **Recuperável:** a cópia do original permite reconstruir à mão o que foi descartado (por exemplo, corrigir o voto
  negativo de um projeto).
- **DDD / Pure Fabrication:** a regra de leitura e recuperação é do domínio `voting` e fica num módulo puro, testável
  sem navegador; o hook fica só com a parte de armazenamento (o "repositório").

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Descartar a votação inteira quando um projeto é inválido | perderia os votos dos outros projetos dela; o projeto é a menor unidade que dá para validar |
| Corrigir o valor inválido (ex.: `votes: -1` → `0`) | inventaria uma contagem; descartar e guardar o original deixa a decisão com a organização |
| Recusar abrir (modo só leitura) quando houver problema | trava a feira por um item; a cópia de segurança já protege o original |
| Só não gravar por cima (sem limpar) | a primeira ação gravaria de qualquer forma; e cada recarga repetiria o problema |
| Guardar os dados num servidor | mudança de arquitetura e de infraestrutura, fora do pedido (a votação é local por decisão documentada no README) |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [src/domains/voting/votingStore.ts](../../src/domains/voting/votingStore.ts) | 1–119 | novo: chaves, validação item a item, recuperação de hashes, migrações |
| [src/domains/voting/useVotings.ts](../../src/domains/voting/useVotings.ts#L1-L40) | 1–40 | `readStore` usa `parseVotingStore`, guarda cópia e grava a versão limpa; validações e chaves saíram para `votingStore.ts` |
| [src/domains/voting/votingStore.test.ts](../../src/domains/voting/votingStore.test.ts) | 1–90 | novo: 16 testes |
| [src/domains/voting/useVotings.test.ts](../../src/domains/voting/useVotings.test.ts) | bloco "dado corrompido não apaga a apuração" | 7 testes novos (23 no total) |
| [README.md](../../README.md#L286-L291) | 286–291 | parágrafo "Dados salvos com problema" |
| [docs/verificacoes/VER-002-devsecops-e-base-de-testes.md](VER-002-devsecops-e-base-de-testes.md) | Riscos | achado marcado como corrigido |
| [docs/verificacoes/README.md](README.md) | "Onde" | VER-004 |

## Lógica

```
ANTES                                               DEPOIS
localStorage (1 projeto com votes:-1)               localStorage (1 projeto com votes:-1)
  └ every(isVoting) = false                           └ parseVotingStore: valida item a item
      └ migração antiga → chave antiga ausente            ├ projeto inválido descartado (1)
          └ { votings: [], usedCodes: [] }                ├ outras votações e projetos mantidos
              └ tela vazia                                ├ usedCodes preservados
                  └ 1ª ação grava vazio                   └ needsBackup = true
                      → votos perdidos                        ├ cópia: …:backup:2026-11-26T…
                      → códigos usados reabertos              ├ grava a versão limpa (1 vez)
                                                              └ aviso no console
```

## Exemplo

Simulação no navegador real (build de produção + Playwright), com o `localStorage` contendo duas votações ("Feira da
Manhã" com 1 projeto e 4 votos; "Feira da Tarde" com 2 projetos, um deles com `votes: -1`) e 1 código usado:

| | Antes (`835022f`) | Depois |
|---|---|---|
| Votações na tela | nenhuma | as 2 |
| Projetos salvos | inalterado até a 1ª ação, que grava vazio | Manhã 1, Tarde 1 (o inválido saiu) |
| Códigos usados | zerados na 1ª ação (teste "depois da próxima gravação" falhava) | 1, preservado |
| Cópia de segurança | não | 1 (`…:backup:<data>`) |
| Aviso no console | não | sim |

## Verificação

**Rodada 1: TDD, sabotagens e simulação**

- **Bug reproduzido antes da correção:** 4 testes novos falharam no código antigo (um projeto inválido; próxima
  gravação; cópia de segurança; JSON quebrado).
- 271 testes passando (23 novos: 16 do módulo puro e 7 do hook); typecheck com 0 erros; `check-doc-secrets`,
  `rpc:grants-check` e `data-api:check` aprovados.
- 10 sabotagens, todas pegas:
  - votação inteira descartada por um projeto;
  - cair na migração antiga;
  - não recuperar hashes;
  - sem remoção de repetidos;
  - regex de hash frouxa;
  - formato intermediário sem filtro;
  - sem cópia;
  - sobrescrever sem espaço para a cópia;
  - não gravar a versão limpa.

  A última passou duas vezes antes de pegar: primeiro faltava um teste de recarga; depois, as duas leituras caíam no
  mesmo milissegundo e geravam a mesma chave de cópia. O teste agora fixa o relógio em dois horários diferentes.
- Simulação no navegador (tabela do Exemplo), antes e depois.

**Rodada 2: revisão independente.** Em andamento no commit. O revisor trabalha numa cópia isolada do repositório
(lição do incidente da VER-003), então o commit não corre risco de levar edição dele. O resultado entra num commit seguinte.

## Riscos

- O que foi descartado não aparece na tela: a organização só fica sabendo pelo aviso no console ou pela chave de cópia.
  Um aviso visual na página seria mudança de interface não pedida (sugestão para depois).
- As cópias de segurança ocupam espaço no `localStorage` (o mesmo tamanho do original, com as imagens). Uma por
  ocorrência de dado corrompido; não há limpeza automática.
- Sem espaço para a cópia, a leitura não grava por cima, mas a próxima ação da organização grava a versão limpa
  (o original se perde nesse caso; os dados válidos e os códigos usados ficam).
- JSON ilegível: as votações em si não são recuperáveis; só os códigos usados.
- A recuperação de hashes pode bloquear uma sequência hexadecimal de 64 caracteres que não seja código (inofensivo).
