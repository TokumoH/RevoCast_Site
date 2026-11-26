# .githooks

| Campo | Valor |
|---|---|
| Id | DIR-githooks |
| Título | .githooks |
| Tipo | infraestrutura (hooks do Git versionados) |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH · Claude Code (execução) |
| Status | ativo |
| Commits | commit da [VER-002](../docs/verificacoes/VER-002-devsecops-e-base-de-testes.md) |
| Arquivos | 2 (listados em "Onde") |

## Propósito

Guarda os hooks do Git do projeto no próprio repositório, para que todo clone use as mesmas verificações.

## Origem

CORE DevSecOps do usuário: verificação `pre-push` antes de enviar código. Criada junto com
[scripts/devsecops/](../scripts/devsecops/README.md) na VER-002.

## Organização

Um arquivo por hook, com o nome que o Git espera (`pre-push`), executável, que só chama um script npm. A lógica fica em
`scripts/devsecops/`, onde é testada.

## Por que esta organização

`.git/hooks/` não é versionado; com `core.hooksPath=.githooks` o hook vem junto com o código e muda por commit,
com revisão.

## Por que não outras organizações

| Opção | Motivo de descarte |
|---|---|
| husky | dependência extra só para apontar `core.hooksPath` |
| Instalar no `npm install` (`prepare`) | alteraria a configuração do Git em CI e no build da Vercel sem pedir |
| Lógica dentro do hook em shell | não roda igual no Windows e não tem teste |

## Onde

| Arquivo | O que contém |
|---|---|
| [pre-push](pre-push) | roda `npm run --silent pre-push -- --hook "$@"` (nome e URL do remoto; o stdin com as refs enviadas passa adiante); falha com mensagem se não houver `npm` no PATH |
| README.md | este arquivo |

## Lógica

1. Uma vez por clone: `npm run hooks:install` (faz `git config core.hooksPath .githooks`; recusa trocar outro `core.hooksPath` sem `--force` e avisa se houver hooks em `.git/hooks`, como o do git-lfs, que deixariam de rodar).
2. A cada `git push`, o Git roda `.githooks/pre-push` e passa no stdin as refs enviadas → `npm run pre-push -- --hook` → [pre-push.mjs](../scripts/devsecops/pre-push.mjs).
3. O modo hook exige pasta limpa e que a branch enviada seja o `HEAD` (tags não precisam), varre o histórico dos commits enviados contra o remoto de destino e não roda nada quando o push só apaga refs.
4. Saída diferente de zero bloqueia o push.

Desativar: `git config --unset core.hooksPath`.

## Exemplo

```bash
npm run hooks:install
git push
```

Com um segredo commitado (mesmo que apagado num commit seguinte), o push para com `✖ pre-push reprovado: check-doc-secrets.`

## Verificação

Arquivos da pasta listados em "Onde"; link para `pre-push.mjs` conferido; `pre-push` com permissão de execução (o `hooks:install` reaplica).

## Riscos

- O hook é opt-in: um clone sem `npm run hooks:install` não verifica nada antes do push.
- `git push --no-verify` pula o hook; não há CI repetindo as verificações no GitHub (pendência).
