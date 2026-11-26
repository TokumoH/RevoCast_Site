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
 * remote: nome do remoto ($1 do hook). Quando o push é para uma URL (sem remoto nomeado), o Git passa a URL também
 * como nome; nesse caso uma branch nova tem o histórico inteiro varrido.
 * Devolve os commits enviados e os intervalos a varrer. Função pura para os testes.
 */
export function parsePushRefs(stdin, remote = "") {
  const pushed = []
  const ranges = []
  let lines = 0
  const namedRemote = /^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(remote)
  for (const line of stdin.split(/\r?\n/)) {
    const [localRef, localSha, remoteRef, remoteSha] = line.trim().split(/\s+/)
    if (!localSha) continue // linha vazia
    lines += 1
    if (ZERO.test(localSha)) continue // remoção de ref: nada é enviado
    pushed.push({ localRef, localSha, remoteRef })
    // Ref nova no remoto: só o que ainda não está em nenhuma branch DESTE remoto (um fork privado não conta).
    // Sem espaço no texto, para passar como um argumento só também no Windows.
    if (!remoteSha || ZERO.test(remoteSha)) ranges.push(namedRemote ? `${localSha}@new:${remote}` : `${localSha}@all`)
    else ranges.push(`${remoteSha}..${localSha}`)
  }
  return { pushed, ranges, lines }
}

/**
 * Regras do modo hook: disco igual ao que vai ser enviado. Devolve a lista de problemas.
 * Só branches precisam ser o HEAD (typecheck, testes e build rodam sobre o disco); uma tag aponta para um commit já
 * existente e tem só o histórico varrido.
 */
export function checkPushMatchesDisk({ pushed, status, head, commitOf }) {
  const problems = []
  // Só é "tag" se for tag dos dois lados: `git push origin refs/tags/x:refs/heads/y` atualiza uma BRANCH.
  const isTag = ({ localRef, remoteRef = "" }) => localRef.startsWith("refs/tags/") && remoteRef.startsWith("refs/tags/")
  const branches = pushed.filter((ref) => !isTag(ref))
  if (branches.length && status.trim() !== "") {
    problems.push("a pasta de trabalho tem mudanças não commitadas ou arquivos novos; commit, stash ou .gitignore antes do push (as verificações rodam sobre o disco)")
  }
  for (const { localRef, localSha } of branches) {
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

const defaultGit = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
const defaultRunStep = (script, extra) => spawnSync("npm", ["run", "--silent", script, ...extra], { cwd: root, stdio: "inherit", shell: process.platform === "win32" }).status

/** git e runStep são injetáveis para os testes. */
export function run({ hook = false, stdin = "", remote = "", steps = STEPS, git = defaultGit, runStep = defaultRunStep } = {}) {
  const results = []
  let ranges = []
  if (hook) {
    const parsed = parsePushRefs(stdin, remote)
    if (parsed.lines === 0) {
      // O Git sempre manda ao menos uma linha por ref; stdin vazio é falha de leitura, e falha não aprova.
      console.error("✖ pre-push: o Git não informou o que vai ser enviado (stdin vazio); push bloqueado.")
      return 1
    }
    if (parsed.pushed.length === 0) {
      console.log("✔ pre-push: nada é enviado (só remoção de refs); nenhuma verificação necessária.")
      return 0
    }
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
    const status = runStep(step.script, extra)
    results.push({ ...step, ok: status === 0, ms: Date.now() - started })
  }
  const { ok, text } = summarize(results)
  console.log(`\n${text}`)
  return ok ? 0 : 1
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2)
  const hook = args.includes("--hook")
  const remote = hook ? (args[args.indexOf("--hook") + 1] ?? "") : ""
  let stdin = ""
  if (hook) {
    try {
      stdin = readFileSync(0, "utf8")
    } catch {
      console.error("✖ pre-push: não foi possível ler as refs enviadas (stdin); push bloqueado.")
      process.exit(1)
    }
  }
  process.exit(run({ hook, stdin, remote }))
}
