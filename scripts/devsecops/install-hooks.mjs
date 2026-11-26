#!/usr/bin/env node
// hooks:install: aponta o Git deste clone para .githooks/, ativando o hook pre-push versionado.
// É opt-in (não roda no npm install) para não alterar a configuração do Git em CI ou no build da Vercel.
// Desfazer: git config --unset core.hooksPath
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { root } from "./lib.mjs"

try {
  execFileSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: root, stdio: "ignore" })
} catch {
  console.error("✖ hooks:install: esta pasta não é um repositório Git.")
  process.exit(1)
}
// Não sobrescreve em silêncio: outro core.hooksPath ou hooks em .git/hooks (ex.: git-lfs) deixariam de rodar.
const current = (() => {
  try {
    return execFileSync("git", ["config", "--get", "core.hooksPath"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
  } catch {
    return ""
  }
})()
const force = process.argv.includes("--force")
if (current && current !== ".githooks" && !force) {
  console.error(`✖ hooks:install: core.hooksPath já aponta para "${current}". Junte os hooks ou rode com --force para trocar.`)
  process.exit(1)
}
// Pasta padrão de hooks (.git/hooks), não a do core.hooksPath atual (que pode já ser .githooks numa reinstalação).
const gitHooksDir = join(execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim(), "hooks")
const existing = current !== ".githooks" && existsSync(resolve(root, gitHooksDir))
  ? readdirSync(resolve(root, gitHooksDir)).filter((name) => !name.endsWith(".sample"))
  : []
if (existing.length) {
  console.warn(`⚠ hooks:install: ${existing.join(", ")} em ${gitHooksDir} deixa(m) de rodar com core.hooksPath=.githooks; copie para .githooks/ se ainda precisar.`)
}
chmodSync(resolve(root, ".githooks/pre-push"), 0o755)
execFileSync("git", ["config", "core.hooksPath", ".githooks"], { cwd: root })
console.log("✔ hooks:install: hook pre-push ativo (core.hooksPath=.githooks). Desfazer: git config --unset core.hooksPath")
