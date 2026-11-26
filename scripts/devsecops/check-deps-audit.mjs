#!/usr/bin/env node
// check-deps-audit: roda `npm audit` sobre o package-lock.json e reprova vulnerabilidades altas ou críticas
// (de dependências de produção e de desenvolvimento: as de desenvolvimento rodam no build da Vercel).
// Moderadas e baixas aparecem como aviso. Sem resposta do registro npm, a verificação falha: segurança não passa por omissão.
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { isMain, main, report, root } from "./lib.mjs"

export const FAIL_LEVELS = ["critical", "high"]
export const WARN_LEVELS = ["moderate", "low"]

/** Interpreta a saída JSON do `npm audit`. Função pura para os testes. */
export function evaluateAudit(json) {
  const counts = json?.metadata?.vulnerabilities
  if (!counts || typeof counts !== "object") {
    const reason = json?.error?.summary ?? json?.message ?? "resposta sem metadata.vulnerabilities"
    return { ok: false, findings: [{ file: "package-lock.json", rule: "audit-unavailable", message: `npm audit não respondeu: ${reason}` }], warnings: [] }
  }
  const advisories = Object.values(json.vulnerabilities ?? {})
  const names = (level) => advisories.filter((v) => v.severity === level).map((v) => v.name).join(", ")
  const findings = FAIL_LEVELS.filter((level) => counts[level] > 0).map((level) => ({
    file: "package-lock.json",
    rule: `vuln-${level}`,
    message: `${counts[level]} vulnerabilidade(s) ${level}: ${names(level) || "veja npm audit"} (corrija com npm audit fix ou atualize a dependência)`,
  }))
  const warnings = WARN_LEVELS.filter((level) => counts[level] > 0).map((level) => `${counts[level]} ${level}: ${names(level)}`)
  return { ok: findings.length === 0, findings, warnings }
}

export function run() {
  if (!existsSync(resolve(root, "package-lock.json"))) {
    return report("check-deps-audit", [{ file: "package-lock.json", rule: "no-lockfile", message: "sem lockfile não há versões fixas para auditar" }])
  }
  const result = spawnSync("npm", ["audit", "--json"], { cwd: root, encoding: "utf8", shell: process.platform === "win32" })
  let json
  try {
    json = JSON.parse(result.stdout || "{}")
  } catch {
    json = { message: (result.stderr || "saída não é JSON").trim().split("\n")[0] }
  }
  const { findings, warnings } = evaluateAudit(json)
  for (const warning of warnings) console.warn(`⚠ check-deps-audit: ${warning}`)
  return report("check-deps-audit", findings, { checked: json?.metadata?.dependencies?.total })
}

if (isMain(import.meta.url)) main("check-deps-audit", run)
