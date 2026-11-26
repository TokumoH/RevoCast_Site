# docs

| Campo | Valor |
|---|---|
| Id | DIR-docs |
| Título | docs |
| Tipo | documentação |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH · Claude Code (execução) |
| Status | ativo |
| Commits | commit da [VER-002](verificacoes/VER-002-devsecops-e-base-de-testes.md) |
| Arquivos | 1 subpasta + README (listados em "Onde") |

## Propósito

Documentação de engenharia do site: decisões, correções e verificações. O guia de uso e edição continua no
[README da raiz](../README.md).

## Origem

Regra do CORE do usuário: todo commit leva um registro em `docs/verificacoes/`. Criada no primeiro commit sob essa regra (VER-002).

## Organização

Uma subpasta por tipo de documento, cada uma com README e, quando houver, um modelo `_modelo-*.md`.

## Por que esta organização

Separa o guia de quem edita conteúdo (README da raiz) do histórico técnico, sem inflar o README principal.

## Por que não outras organizações

| Opção | Motivo de descarte |
|---|---|
| Tudo no README da raiz | já tem mais de 300 linhas e é voltado a quem edita conteúdo |
| Wiki do GitHub | fora do versionamento do código; não acompanha o commit |

## Onde

| Item | O que contém |
|---|---|
| [verificacoes/](verificacoes/README.md) | registros de correção e verificação (um por mudança) |
| README.md | este arquivo |

## Lógica

Mudança no código → registro em `verificacoes/` no mesmo commit → o registro aponta para os arquivos e linhas tocados.

## Exemplo

Para saber por que existe o `pre-push`, abra [verificacoes/VER-002](verificacoes/VER-002-devsecops-e-base-de-testes.md).

## Verificação

Subpasta listada e com README próprio; links conferidos.

## Riscos

Nenhum conhecido.
