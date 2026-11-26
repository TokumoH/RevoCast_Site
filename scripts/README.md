# scripts

| Campo | Valor |
|---|---|
| Id | DIR-scripts |
| Título | scripts |
| Tipo | ferramentas de linha de comando |
| Data | 2026-11-26 (README; pasta existe desde `a779ae4`) |
| Usuário responsável | TokumoH · Claude Code (README) |
| Status | ativo |
| Commits | `a779ae4` (vote-code.mjs); commit da [VER-002](../docs/verificacoes/VER-002-devsecops-e-base-de-testes.md) (devsecops/ e este README) |
| Arquivos | 2 itens + README (listados em "Onde") |

## Propósito

Ferramentas que rodam no terminal da organização e nunca vão para o bundle do site.

## Origem

`vote-code.mjs` foi criado em `a779ae4` (votação presencial com códigos). `devsecops/` entrou na VER-002.

## Organização

Um arquivo `.mjs` por ferramenta, chamado por um script do `package.json`. Ferramentas com vários arquivos ganham subpasta com README.

## Por que esta organização

Separa as ferramentas de operação do código do site (`src/`) e da função serverless (`api/`), sem misturar as camadas.

## Por que não outras organizações

| Opção | Motivo de descarte |
|---|---|
| Ferramentas dentro de `src/` | entrariam no alcance do bundle e do `tsconfig` do site |
| Uma pasta por ferramenta, sempre | burocracia para um arquivo só, como o `vote-code.mjs` |

## Onde

| Item | O que contém |
|---|---|
| [vote-code.mjs](vote-code.mjs) | gera e confere os códigos da votação (`npm run vote-codes`) |
| [devsecops/](devsecops/README.md) | verificações de segurança e qualidade do `pre-push` |
| README.md | este arquivo |

## Lógica

`package.json` → `npm run <script>` → `node scripts/...`. O `vote-code.mjs` grava os hashes em `public/` e os códigos em `private/` (fora do Git).

## Exemplo

```bash
npm run vote-codes -- generate 100
npm run pre-push
```

## Verificação

Itens listados em "Onde" conferidos com `ls`; `devsecops/` tem README próprio.

## Riscos

`vote-code.mjs` não tem teste direto: ele executa a ação ao ser importado e grava em caminhos fixos. A paridade do hash
com o site é coberta por `useVotings.test.ts`, que reimplementa o mesmo cálculo (veja os riscos da VER-002).
