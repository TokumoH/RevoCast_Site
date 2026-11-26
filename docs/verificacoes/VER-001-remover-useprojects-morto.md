# VER-001 — Remover `useProjects.ts`, código morto que quebra o typecheck

| Campo | Valor |
|---|---|
| Id | VER-001 |
| Título | Remover `src/domains/voting/useProjects.ts` (código morto) |
| Gravidade | média |
| Tipo | correção |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH (autorizou a remoção em 2026-11-26) · Claude Code (análise e execução) |
| Status de implementação | implementado |
| Commits | `629281a` (registro como proposta); commit da remoção (`git log --format=%h -1 -- src/domains/voting/useProjects.ts`) |
| Arquivos | `src/domains/voting/useProjects.ts` (removido) |

## Problema

`npm run typecheck` falha na branch `v3` com 2 erros, os dois em `src/domains/voting/useProjects.ts`:

```
useProjects.ts(23,22): error TS2322: ... Property 'votes' is missing in type '{ ...; voted: boolean; }'
useProjects.ts(26,116): error TS2551: Property 'voted' does not exist on type 'Project'. Did you mean 'votes'?
```

Efeito: o site publicado não é afetado (o `vite build` não checa tipos e o arquivo não é importado), mas o typecheck
fica sempre vermelho, o que esconde erros novos. Com o `pre-push` da [VER-002](VER-002-devsecops-e-base-de-testes.md),
todo `git push` com o hook ativo é bloqueado até isto ser resolvido.

## Era proposital?

Não. É resto de uma versão anterior:

| Evidência | O que mostra |
|---|---|
| `8cb8048` (2026-10-25) cria `useProjects.ts` | votação em memória, com `voted: boolean` e `toggleVote` (alternar like) |
| `a779ae4` (2026-10-28) cria `useVotings.ts` e muda `model.ts` | `Project` passa a ter `votes: number`; votação persistida com códigos; `useProjects.ts` não foi atualizado nem removido |
| `grep -rn useProjects src` | nenhum import; `src/domains/voting/index.ts` só exporta `VotingPage` |
| README, seção "Como o uso único funciona" | "o botão não funciona como alternância de like", isto é, o comportamento de `useProjects` foi rejeitado de propósito |

## Solução

Apagar `src/domains/voting/useProjects.ts`.

## Por que esta solução

O hook não tem rota nem import, e a regra de negócio dele (alternar like, sem código, sem persistência) foi substituída
por `useVotings`. Remover elimina o erro na origem e evita que alguém reaproveite um hook que não respeita o uso único dos códigos.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Corrigir os tipos (`voted` → `votes`) | manteria um segundo hook de votação, sem persistência e sem código, que contradiz a regra atual (componente repetido) |
| Excluir o arquivo do `tsconfig` | esconde o erro e mantém o código morto |
| Tirar o `typecheck` do `pre-push` | enfraquece a verificação de todo o projeto por causa de um arquivo |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| `src/domains/voting/useProjects.ts` (removido; conteúdo em `git show 8cb8048:src/domains/voting/useProjects.ts`) | 1–53 | removido |

## Lógica

Antes: `tsc --noEmit` → 2 erros → `typecheck` e `pre-push` reprovados.
Depois: `tsc --noEmit` → 0 erros → `pre-push` todo verde.

## Exemplo

Simulação numa cópia descartável (git worktree no scratchpad) com o arquivo removido e o conteúdo da VER-002:
`npm run pre-push` → 7 de 7 etapas aprovadas (typecheck 0 erros, todos os testes passando, build ok); no modo hook, 8 de 8 (com o `push-scope`).
No repositório real, sem a remoção: 6 de 7, reprovado só no typecheck.

## Verificação

| # | Verificação | Como | Resultado |
|---|---|---|---|
| 1 | referências | `grep -rn "useProjects\|toggleVote" src README.md` | só o próprio arquivo |
| 2 | histórico | `git log --follow` e `git log -S useProjects` | criado em `8cb8048`, abandonado em `a779ae4` |
| 3 | simulação | `pre-push` na cópia sem o arquivo | aprovado (7/7) |
| 4 | remoção real | `git rm`; `grep -rn useProjects` em `src`, `api`, `tests`, `scripts`, `vite-plugins` | nenhuma referência |
| 5 | `tsc --noEmit` no repositório real | depois da remoção | 0 erros (antes: 2) |
| 6 | `npm run pre-push` no repositório real | depois da remoção | **7 de 7 aprovadas** (228 testes, build ok) |

## Riscos

- Histórico: a primeira tentativa de remoção foi bloqueada pelo classificador de permissões do modo automático, e o
  registro ficou como "somente documentação" no `629281a`. O usuário autorizou depois, e a remoção foi aplicada.
- Nenhum risco funcional identificado: o arquivo não entra no bundle.
