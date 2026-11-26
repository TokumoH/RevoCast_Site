#!/usr/bin/env node
// hooks:install: aponta o Git deste clone para .githooks/, ativando o hook pre-push versionado.
// É opt-in (não roda no npm install) para não alterar a configuração do Git em CI ou no build da Vercel.
// Desfazer: git config --unset core.hooksPath
import { execFileSync } from "node:child_process"
import { chmodSync } from "node:fs"
import { resolve } from "node:path"
import { root } from "./lib.mjs"

try {
  execFileSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: root, stdio: "ignore" })
} catch {
  console.error("✖ hooks:install: esta pasta não é um repositório Git.")
  process.exit(1)
}
chmodSync(resolve(root, ".githooks/pre-push"), 0o755)
execFileSync("git", ["config", "core.hooksPath", ".githooks"], { cwd: root })
console.log("✔ hooks:install: hook pre-push ativo (core.hooksPath=.githooks). Desfazer: git config --unset core.hooksPath")
