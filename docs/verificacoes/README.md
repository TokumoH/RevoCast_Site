# docs/verificacoes

| Campo | Valor |
|---|---|
| Id | DIR-docs-verificacoes |
| Título | verificacoes |
| Tipo | documentação (registros de correção) |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH · Claude Code (execução) |
| Status | ativo |
| Commits | commit da [VER-002](VER-002-devsecops-e-base-de-testes.md) |
| Arquivos | 5 + README (listados em "Onde") |

## Propósito

Um registro por mudança: o problema, se era proposital, a solução, por que ela e não outras, onde mudou, a prova
(testes, simulações, sabotagens) e os riscos. É a rastreabilidade de cada commit.

## Origem

Regra do CORE do usuário: "todo commit leva documento em `docs/verificacoes/`". Pasta e modelo criados na VER-002.

## Organização

- Nome: `VER-NNN-slug.md`. `NNN` sequencial com 3 dígitos; slug em minúsculas, sem acento, com hífens.
- Modelo: [_modelo-registro-de-correcao.md](_modelo-registro-de-correcao.md). O `_` no início o mantém no topo da listagem.
- Status no cabeçalho: `implementado` (código no mesmo commit) ou `somente documentação` (proposta aguardando decisão).
- Campo "Commits": o commit que adiciona o registro é achado com `git log --format=%h -1 -- <arquivo>` (o hash não existe antes do commit).

## Por que esta organização

Número sequencial dá ordem e referência curta ("VER-002"); o slug diz o assunto sem abrir o arquivo; um modelo único
garante as mesmas seções em todos os registros.

## Por que não outras organizações

| Opção | Motivo de descarte |
|---|---|
| Nome por data | várias mudanças no mesmo dia colidem; referência longa |
| Um CHANGELOG único | não comporta a prova e as alternativas descartadas de cada mudança |
| Registro na mensagem de commit | não tem tabelas nem links e é difícil de buscar |

## Onde

| Arquivo | O que contém |
|---|---|
| [_modelo-registro-de-correcao.md](_modelo-registro-de-correcao.md) | modelo com todas as seções obrigatórias |
| [VER-001-remover-useprojects-morto.md](VER-001-remover-useprojects-morto.md) | remover `useProjects.ts`, código morto que quebrava o typecheck (implementado) |
| [VER-002-devsecops-e-base-de-testes.md](VER-002-devsecops-e-base-de-testes.md) | scripts DevSecOps, hook `pre-push` e base de testes com Vitest (implementado) |
| [VER-003-equipe-configuravel-no-build.md](VER-003-equipe-configuravel-no-build.md) | integrantes da página Equipe vindos de `TEAM_MEMBERS` (Vercel) ou `members.json`, no build (implementado) |
| [VER-004-readstore-sem-perda-de-votacoes.md](VER-004-readstore-sem-perda-de-votacoes.md) | dado salvo parcialmente corrompido não apaga mais as votações nem os códigos usados (implementado) |
| README.md | este arquivo |

## Lógica

1. Copie o modelo para o próximo número livre.
2. Preencha durante a mudança, não depois (a verificação registra o que foi rodado de fato).
3. Faça o commit do registro junto com o código; atualize a tabela "Onde" deste README no mesmo commit.

## Exemplo

Próximo registro: `cp _modelo-registro-de-correcao.md VER-005-<assunto>.md`, preencher e acrescentar uma linha em "Onde".

## Verificação

Todos os arquivos da pasta listados em "Onde"; nenhum item listado é inexistente; links relativos conferidos.

## Riscos

Nenhuma pendência de status: VER-001 foi aplicada depois da autorização do usuário.
