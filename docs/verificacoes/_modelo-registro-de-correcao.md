# VER-NNN — Título curto da mudança

<!-- Copie este arquivo para VER-NNN-slug.md (próximo número livre, slug em minúsculas com hífens) e preencha tudo.
     Seção que não se aplica: escreva "não se aplica" e o motivo; não apague a seção. -->

| Campo | Valor |
|---|---|
| Id | VER-NNN |
| Título | … |
| Gravidade | crítica · alta · média · baixa · nit |
| Tipo | correção · funcionalidade · segurança · refatoração · documentação · infraestrutura |
| Data | AAAA-MM-DD |
| Usuário responsável | quem aprovou · quem executou |
| Status de implementação | implementado · somente documentação |
| Commits | commit que adiciona este arquivo (`git log --format=%h -1 -- <este arquivo>`); outros, por hash |
| Arquivos | lista dos arquivos tocados |

## Problema

Resumo do que estava errado e qual efeito tinha (para quem usa o site, para quem mantém, para a segurança).

## Era proposital?

Histórico e evidências: commit de origem, comentários, specs, tasks, tentativas anteriores. Concluir: sim, não ou em parte.

## Solução

Resumo da solução.

## Por que esta solução

Raciocínio: como ela resolve a causa (não só o sintoma) e respeita a arquitetura (DDD, GRASP Pure Fabrication, Componentes).

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| … | … |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| `[caminho](../../caminho#L1-L10)` (link relativo com âncora de linha) | 1–10 | … |

## Lógica

Passo a passo, antes x depois. Diagramas, tabelas ou fluxogramas quando ajudarem.

## Exemplo

Caso real com números que comprovem o antes x depois.

## Verificação

| # | Verificação | Como | Resultado |
|---|---|---|---|
| 1 | testes | `npm test` | … |
| 2 | sabotagem | alteração proposital que os testes devem pegar | … |

Duas verificações seguidas sem erro, por abordagens diferentes. Nits corrigidos ficam listados aqui, com a reconferência pontual.

## Riscos

O que não foi verificado, efeitos colaterais possíveis, pendências.
