#!/usr/bin/env node
// pre-push: roda todas as verificações antes de enviar código ao GitHub e mostra um resumo.
// Executa tudo mesmo quando uma etapa falha (para mostrar todos os problemas de uma vez) e sai com erro se alguma falhou.
//
// Modo hook (`--hook`, usado por .githooks/pre-push): o Git informa no stdin o que vai ser enviado. Como typecheck,
// testes e build rodam sobre os arquivos em disco, o push só é aceito se o disco for exatamente o que vai ser enviado:
//   - pasta de trabalho limpa (nada modificado nem arquivo novo fora do .gitignore);
//   - cada commit enviado é o HEAD atual (para enviar outra branch, faça checkout dela antes);
//   - os commits enviados também têm o histórico varrido pelo check-doc-secrets (segredo commitado e depois apagado).
// Modo manual (`npm run pre-push`): verifica os arquivos em disco, sem as regras acima.
import { execFileSync, spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { isMain, root } from "./lib.mjs"

// Ordem: as rápidas e locais primeiro; build e auditoria (rede) por último.
export const STEPS = [
  { script: "check-doc-secrets", what: "segredos e códigos de votação em texto puro" },
  { script: "rpc:grants-check", what: "concessões das funções em api/" },
  { script: "data-api:check", what: "caminho dos dados e exposição no navegador" },
  { script: "typecheck", what: "tipos TypeScript" },
  { script: "test", what: "testes automatizados" },
  { script: "build", what: "build de produção (o mesmo da Vercel)" },
  { script: "check-deps-audit", what: "vulnerabilidades nas dependências" },
]

const ZERO = /^0+$/

/**
 * Lê as linhas que o Git passa ao hook pre-push: "<ref local> <sha local> <ref remota> <sha remota>".
 * Devolve os commits enviados e os intervalos a varrer. Função pura para os testes.
 */
export function parsePushRefs(stdin) {
  const pushed = []
  const ranges = []
  for (const line of stdin.split(/\r?\n/)) {
    const [localRef, localSha, remoteRef, remoteSha] = line.trim().split(/\s+/)
    if (!localSha || ZERO.test(localSha)) continue // linha vazia ou remoção de branch: nada é enviado
    pushed.push({ localRef, localSha, remoteRef })
    // Branch nova no remoto: "<sha>@new" = commits que ainda não estão em nenhuma branch remota conhecida (sem espaço,
    // para passar como um argumento só também no Windows).
    ranges.push(!remoteSha || ZERO.test(remoteSha) ? `${localSha}@new` : `${remoteSha}..${localSha}`)
  }
  return { pushed, ranges }
}

/** Regras do modo hook: disco igual ao que vai ser enviado. Devolve a lista de problemas. */
export function checkPushMatchesDisk({ pushed, status, head, commitOf }) {
  const problems = []
  if (status.trim() !== "") {
    problems.push("a pasta de trabalho tem mudanças não commitadas ou arquivos novos; commit, stash ou .gitignore antes do push (as verificações rodam sobre o disco)")
  }
  for (const { localRef, localSha } of pushed) {
    if (commitOf(localSha) !== head) problems.push(`${localRef} (${localSha.slice(0, 7)}) não é o HEAD atual; faça checkout dessa branch antes de enviá-la`)
  }
  return problems
}

/** Monta o resumo final a partir dos resultados. Função pura para os testes. */
export function summarize(results) {
  const failed = results.filter((r) => !r.ok)
  const lines = results.map((r) => `${r.ok ? "✔" : "✖"} ${r.script.padEnd(18)} ${String(r.ms).padStart(6)} ms  ${r.what}`)
  lines.push(failed.length ? `\n✖ pre-push reprovado: ${failed.map((r) => r.script).join(", ")}.` : "\n✔ pre-push aprovado.")
  return { ok: failed.length === 0, text: lines.join("\n") }
}

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()

export function run({ hook = false, stdin = "", steps = STEPS } = {}) {
  const results = []
  let ranges = []
  if (hook) {
    const parsed = parsePushRefs(stdin)
    ranges = parsed.ranges
    const started = Date.now()
    const problems = checkPushMatchesDisk({
      pushed: parsed.pushed,
      status: git("status", "--porcelain"),
      head: git("rev-parse", "HEAD"),
      commitOf: (sha) => git("rev-parse", `${sha}^{commit}`),
    })
    console.log("\n▶ push-scope — o que vai ser enviado é o que está em disco")
    for (const p of problems) console.error(`  ✖ ${p}`)
    results.push({ script: "push-scope", what: "disco igual ao que vai ser enviado", ok: problems.length === 0, ms: Date.now() - started })
  }
  for (const step of steps) {
    console.log(`\n▶ ${step.script} — ${step.what}`)
    const extra = step.script === "check-doc-secrets" && ranges.length ? ["--", "--range", ...ranges] : []
    const started = Date.now()
    const result = spawnSync("npm", ["run", "--silent", step.script, ...extra], { cwd: root, stdio: "inherit", shell: process.platform === "win32" })
    results.push({ ...step, ok: result.status === 0, ms: Date.now() - started })
  }
  const { ok, text } = summarize(results)
  console.log(`\n${text}`)
  return ok ? 0 : 1
}

if (isMain(import.meta.url)) {
  const hook = process.argv.includes("--hook")
  let stdin = ""
  if (hook) {
    try {
      stdin = readFileSync(0, "utf8")
    } catch {
      stdin = ""
    }
  }
  process.exit(run({ hook, stdin }))
}
