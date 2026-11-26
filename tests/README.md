# tests

| Campo | Valor |
|---|---|
| Id | DIR-tests |
| Título | tests |
| Tipo | testes automatizados |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH · Claude Code (execução) |
| Status | ativo |
| Commits | commit da [VER-002](../docs/verificacoes/VER-002-devsecops-e-base-de-testes.md) |
| Arquivos | 2 (listados em "Onde") |

## Propósito

Testes do que não pode ficar ao lado do código testado. Hoje: a função serverless `api/episodes.ts`.

## Origem

Base de testes da VER-002. A Vercel publica **todo** arquivo de `api/` como endpoint, então um
`api/episodes.test.ts` viraria a rota pública `/api/episodes.test` (o `rpc:grants-check` também barraria).

## Organização

- Convenção geral do projeto: o teste fica **ao lado** do módulo (`src/domains/<domínio>/<arquivo>.test.ts`), como o código de cada domínio.
- Só vem para cá o que não pode ficar ao lado: nome `<pasta>-<arquivo>.test.ts`, sem subpastas.
- Ambiente padrão Node; testes de DOM declaram `// @vitest-environment jsdom` na primeira linha. Configuração em [vitest.config.ts](../vitest.config.ts).

## Por que esta organização

Teste ao lado do módulo mantém cada domínio coeso (DDD): quem mexe em `voting/` vê o teste de `voting/`. Esta pasta é
a exceção mínima, imposta pela Vercel.

## Por que não outras organizações

| Opção | Motivo de descarte |
|---|---|
| Todos os testes em `tests/` espelhando `src/` | separa o teste do domínio e exige um README por subpasta |
| `api/__tests__/` | continua dentro de `api/`, ou seja, publicado como função |
| `.vercelignore` para esconder testes em `api/` | proteção frágil: esquecer a regra publica o teste |

## Onde

| Arquivo | O que contém |
|---|---|
| [api-episodes.test.ts](api-episodes.test.ts) | `api/episodes.ts`: só GET, 503 sem chave, paginação, tags Episódio/Corte, ordem, inscritos ocultos, 502 sem vazar a chave |
| README.md | este arquivo |

## Lógica

`npm test` roda o Vitest com `src/**/*.test.{ts,tsx}`, `tests/**/*.test.ts` e `scripts/**/*.test.mjs`. A YouTube Data
API é simulada com `vi.stubGlobal("fetch", …)`; nenhum teste usa rede ou chave real.

## Exemplo

```bash
npx vitest run tests/api-episodes.test.ts
```

## Verificação

Arquivos da pasta listados em "Onde"; links conferidos; 10 testes passando; sabotagens em
[VER-002](../docs/verificacoes/VER-002-devsecops-e-base-de-testes.md).

## Riscos

Os testes cobrem o contrato simulado da YouTube Data API; mudança real na API do Google não é detectada aqui.
