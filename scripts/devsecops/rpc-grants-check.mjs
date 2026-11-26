#!/usr/bin/env node
// rpc:grants-check: cada arquivo de código em api/ é publicado pela Vercel como função (um "RPC" público).
// Esta verificação exige que todo endpoint tenha concessão explícita em rpc-grants.json e que o código
// respeite essa concessão: métodos HTTP, variáveis de ambiente, sem CORS aberto e sem vazar segredo ou erro interno.
// Limites: análise estática por padrões (não executa nem compila o código); comentários são ignorados.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { findCalls, isMain, lineOf, listRepoFiles, main, report, root, stripComments } from "./lib.mjs"

export const MANIFEST_PATH = "scripts/devsecops/rpc-grants.json"
const SUPPORTED_ACCESS = new Set(["public"])
const HTTP_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
// Chamadas cujo conteúdo sai do servidor (resposta ao cliente ou log).
const OUTPUT_CALLS = String.raw`\brespond|console\.\w+|\.end|\.json|\.send|\.write|\.writeHead|JSON\.stringify`

/**
 * A Vercel transforma em função todo arquivo de código em api/, exceto os que começam com "_" (em qualquer nível)
 * e as declarações de tipo (.d.ts). Arquivos que não são código (README, .json) não viram rota.
 */
export function isFunctionFile(file) {
  if (!file.startsWith("api/")) return false
  if (file.split("/").some((part) => part.startsWith("_"))) return false
  if (/\.d\.[cm]?ts$/.test(file)) return false
  return /\.(?:[cm]?[jt]s|[jt]sx|py|go|rb)$/.test(file)
}

/** As regras deste arquivo entendem JavaScript/TypeScript; função em outra linguagem exige revisão manual. */
const isJsLike = (file) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file)

/** Métodos que o código aceita, deduzidos de comparações com request.method, req.method ou `method` desestruturado. */
export function allowedMethods(source) {
  const code = stripComments(source)
  const methods = new Set()
  const destructured = /\{[^}]*\bmethod\b[^}]*\}\s*=\s*(?:request|req)\b/.test(code)
  const subject = destructured ? String.raw`(?:\b(?:request|req)\.method|\bmethod)` : String.raw`\b(?:request|req)\.method`
  for (const m of code.matchAll(new RegExp(`${subject}\\s*(?:!==|===|!=|==)\\s*["'\`]([A-Z]+)["'\`]`, "g"))) methods.add(m[1])
  return methods
}

/** Nomes que apontam para process.env (o próprio e apelidos como `const env = process.env`). */
function envAliases(code) {
  const aliases = ["process\\.env"]
  for (const m of code.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*process\.env\b(?!\.|\[)/g)) aliases.push(`\\b${m[1]}`)
  return aliases
}

/** Variáveis de ambiente lidas pelo código, com o nome local de cada uma quando é guardada numa variável. */
export function envReads(source) {
  const code = stripComments(source)
  const reads = []
  for (const alias of envAliases(code)) {
    for (const m of code.matchAll(new RegExp(`(?:(?:const|let|var)\\s+(\\w+)\\s*=\\s*)?${alias}(?:\\.([A-Z0-9_]+)|\\[\\s*["'\`]([A-Z0-9_]+)["'\`]\\s*\\])`, "g"))) {
      reads.push({ name: m[2] ?? m[3], local: m[1] })
    }
    for (const m of code.matchAll(new RegExp(`(?:const|let|var)\\s*\\{([^}]+)\\}\\s*=\\s*${alias}\\b(?!\\.|\\[)`, "g"))) {
      for (const part of m[1].split(",")) {
        const [name, local] = part.split(":").map((s) => s.trim())
        if (name) reads.push({ name, local: local || name })
      }
    }
  }
  return reads
}

/** Compatibilidade: só os nomes das variáveis lidas. */
export const envNames = (source) => new Set(envReads(source).map((r) => r.name))

/** Verifica um endpoint contra a sua concessão. Função pura para os testes. */
export function checkEndpoint(file, source, grant) {
  const code = stripComments(source)
  const findings = []
  const add = (rule, message, index) => findings.push({ file, line: index === undefined ? undefined : lineOf(code, index), rule, message })

  if (!grant) {
    add("missing-grant", `endpoint sem concessão em ${MANIFEST_PATH}; todo arquivo de código em api/ vira rota pública`)
    return findings
  }
  if (!isJsLike(file)) {
    // Barreira definitiva (sem liberação): o projeto é JS/TS; uma função em outra linguagem precisa de regras próprias antes.
    add("unsupported-language", "função fora de JS/TS: não há regras automáticas para ela; converta para TS ou estenda o rpc:grants-check antes de publicar")
    return findings
  }
  if (!SUPPORTED_ACCESS.has(grant.access)) add("unsupported-access", `access "${grant.access}" não tem verificação implementada; revise antes de publicar`)
  const declared = new Set(grant.methods ?? [])
  for (const method of declared) if (!HTTP_METHODS.has(method)) add("invalid-method", `método "${method}" inválido no manifesto`)

  if (!/export\s+default\s/.test(code)) add("no-default-export", "a Vercel exige export default do handler")

  const methods = allowedMethods(code)
  if (methods.size === 0) add("no-method-guard", "o handler não restringe o método HTTP (compare request.method e responda 405)")
  else {
    const extra = [...methods].filter((m) => !declared.has(m))
    const missing = [...declared].filter((m) => !methods.has(m))
    if (extra.length) add("method-not-granted", `o código aceita ${extra.join(", ")} sem concessão`)
    if (missing.length) add("method-not-implemented", `o manifesto concede ${missing.join(", ")}, mas o código não aceita`)
  }
  if (methods.size > 0 && !/setHeader\(\s*["'`]Allow["'`]/.test(code)) add("no-allow-header", "resposta 405 sem cabeçalho Allow")

  const cors = code.match(/["'`]?Access-Control-Allow-Origin["'`]?\s*[,:]\s*["'`]\*["'`]/i)
  if (cors) add("cors-wildcard", "CORS liberado para qualquer origem", cors.index)

  const grantedEnv = new Set(grant.env ?? [])
  const reads = envReads(code)
  for (const name of new Set(reads.map((r) => r.name))) {
    if (!grantedEnv.has(name)) add("env-not-granted", `lê ${name} sem declarar em "env" no manifesto`)
  }

  // O conteúdo de toda chamada que responde ao cliente ou escreve log, mesmo em várias linhas.
  const outputs = findCalls(code, OUTPUT_CALLS)
  const secretLocals = [...new Set(reads.map((r) => r.local).filter(Boolean))]
  for (const local of secretLocals) {
    const leak = outputs.find((call) => new RegExp(`\\b${local}\\b`).test(call.args))
    if (leak) add("secret-echo", `a variável ${local} (segredo) aparece em ${leak.callee}(...)`, leak.index)
  }
  const directLeak = outputs.find((call) => /process\.env\b/.test(call.args))
  if (directLeak) add("secret-echo", `process.env aparece em ${directLeak.callee}(...)`, directLeak.index)

  const errorDetail = /\.message\b|\.stack\b|String\(\s*(?:error|err|e)\s*\)|\$\{\s*(?:error|err|e)(?:\.\w+)?\s*\}|:\s*(?:error|err|e)\s*[,}]/
  const errorLeak = outputs.find((call) => !/^console\./.test(call.callee) && errorDetail.test(call.args))
  if (errorLeak) add("error-detail-leak", "detalhe interno de erro enviado ao cliente; responda com mensagem genérica", errorLeak.index)

  return findings
}

/** Compara a lista de funções de api/ com o manifesto (concessões órfãs também são erro). */
export function checkAll(apiFiles, manifest, readSource) {
  const endpoints = manifest?.endpoints ?? {}
  const findings = []
  for (const file of apiFiles) findings.push(...checkEndpoint(file, readSource(file), endpoints[file]))
  for (const file of Object.keys(endpoints)) {
    if (!apiFiles.includes(file)) findings.push({ file: MANIFEST_PATH, rule: "stale-grant", message: `concessão para ${file}, que não existe mais` })
  }
  return findings
}

export function run() {
  let manifest
  try {
    manifest = JSON.parse(readFileSync(resolve(root, MANIFEST_PATH), "utf8"))
  } catch (error) {
    return report("rpc:grants-check", [{ file: MANIFEST_PATH, rule: "manifest", message: `manifesto ilegível: ${error.message}` }])
  }
  const apiFiles = listRepoFiles().filter(isFunctionFile)
  const findings = checkAll(apiFiles, manifest, (file) => readFileSync(resolve(root, file), "utf8"))
  return report("rpc:grants-check", findings, { checked: apiFiles.length })
}

if (isMain(import.meta.url)) main("rpc:grants-check", run)
