# vite-plugins

| Campo | Valor |
|---|---|
| Id | DIR-vite-plugins |
| Título | vite-plugins |
| Tipo | infraestrutura de build |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH (pedido) · Claude Code (execução) |
| Status | ativo |
| Commits | commit da [VER-003](../docs/verificacoes/VER-003-equipe-configuravel-no-build.md) |
| Arquivos | 2 + README (listados em "Onde") |

## Propósito

Plugins do Vite próprios do projeto: código que roda **só no build** (Node) e entrega dados prontos ao site, sem ir
para o navegador.

## Origem

VER-003: a lista de integrantes da página Equipe sai do código e passa a vir da variável `TEAM_MEMBERS` (Vercel) ou do
arquivo `src/domains/team/members.json`, resolvida no build.

## Organização

- Um arquivo por plugin (`<assunto>.ts`), com o teste ao lado (`<assunto>.test.ts`).
- O plugin só faz a parte de build (ler variável e arquivo, avisar, falhar). A regra de negócio (o que é um integrante
  válido) fica no domínio: `src/domains/team/members-source.ts`.
- Registrado em `vite.config.ts`; o `vitest.config.ts` herda os plugins, então os testes veem o mesmo módulo virtual do build.

## Por que esta organização

Pure Fabrication: ler variável de ambiente e disco no build não é responsabilidade de nenhum domínio, então fica numa
fabricação fora de `src/`. A validação continua no domínio `team` (DDD), pura e testável, sem depender de Node.

## Por que não outras organizações

| Opção | Motivo de descarte |
|---|---|
| Pasta `build/` | já está no `.gitignore` (saída de build) |
| Plugin dentro do `vite.config.ts` | mistura configuração com lógica e dificulta o teste |
| Plugin em `src/domains/team/` | código Node (fs, process.env) dentro da pasta do bundle do navegador |
| `define` no `vite.config` com `process.env` | o `data-api:check` barra (é o caminho clássico para vazar segredo no bundle) e não valida nada |

## Onde

| Arquivo | O que contém |
|---|---|
| [team-members.ts](team-members.ts) | módulo virtual `virtual:team-members`: `TEAM_MEMBERS` ou `members.json`, validação, erro de build, aviso de foto ausente |
| [team-members.test.ts](team-members.test.ts) | 9 testes do plugin (projeto falso em pasta temporária e servidor de dev real) |
| README.md | este arquivo |

## Lógica

```mermaid
flowchart LR
  env["TEAM_MEMBERS (Vercel / .env.local)"] --> p[team-members.ts]
  file[src/domains/team/members.json] --> p
  p --> v["members-source.ts (validação do domínio)"]
  v -- inválido --> x[build falha com a lista de problemas]
  v -- válido --> m["virtual:team-members"] --> d[team/data.ts] --> page[TeamPage: grade de cards]
```

## Exemplo

```bash
TEAM_MEMBERS=$'Ana | Apresentação | membro01.svg\nBruno | Edição' npm run build
```

O site sai com 2 cards ("Equipe · 2 integrantes"). Com `TEAM_MEMBERS='Ana'`, o build para com
`Equipe inválida (variável TEAM_MEMBERS): linha 1: "role" (função) é obrigatório`.

## Verificação

Arquivos listados em "Onde"; links conferidos; 9 testes do plugin (inclui recarga num servidor de dev real); builds reais com variável válida, inválida e com foto ausente (VER-003).

## Riscos

`TEAM_MEMBERS` é lida no build: mudar no painel da Vercel só vale depois de um novo deploy.
