#!/usr/bin/env node
// check-doc-secrets: procura credenciais e códigos de votação em texto puro em tudo que pode ir para o Git
// (documentação, código, configuração). Arquivos ignorados pelo .gitignore (ex.: .env.local, private/) ficam de fora,
// porque não são publicados; mas se alguém forçar um deles no Git, a verificação acusa.
// Com --range <a..b> (usado pelo hook pre-push), varre também as linhas ADICIONADAS nos commits que vão ser enviados:
// um segredo commitado e depois apagado continua no histórico e seria publicado.
import { execFileSync } from "node:child_process"
import { isMain, lineOf, listRepoFiles, listTrackedFiles, main, readText, report, root } from "./lib.mjs"

/**
 * Marcador para liberar um exemplo propositalmente parecido com segredo. Precisa nomear a regra liberada,
 * para não esconder uma chave real na mesma linha: `devsecops:allow-secret:google-api-key`.
 */
export const ALLOW_MARKER = "devsecops:allow-secret"

// Padrões de credenciais conhecidas (formato documentado pelos emissores).
export const SECRET_PATTERNS = [
  { rule: "google-api-key", regex: /AIza[0-9A-Za-z_-]{35}/g, message: "chave de API do Google (ex.: YOUTUBE_API_KEY)" },
  { rule: "github-token", regex: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/g, message: "token do GitHub" },
  { rule: "aws-access-key", regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, message: "chave de acesso da AWS" },
  { rule: "private-key", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, message: "chave privada" },
  { rule: "slack-token", regex: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, message: "token do Slack" },
  { rule: "stripe-live-key", regex: /\b[sr]k_live_[0-9A-Za-z]{16,}/g, message: "chave de produção do Stripe" },
  { rule: "llm-api-key", regex: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/g, message: "chave de API de LLM (OpenAI/Anthropic)" },
  { rule: "jwt", regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, message: "token JWT" },
  { rule: "url-credentials", regex: /\bhttps?:\/\/[^\s/:@"'`]+:[^\s/@"'`]+@[^\s"'`]+/g, message: "usuário e senha dentro de URL" },
]

const SECRET_NAME = "[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD)[A-Z0-9_]*"
// [ \t]* em vez de \s*: \s também casa a quebra de linha e leria o valor da linha seguinte.
// 1) .env, shell e lista Markdown (`NOME=valor`, `export NOME=valor`, `- NOME=valor`): qualquer valor preenchido.
const ASSIGN_ENV = new RegExp(`^[ \\t]*(?:[-*][ \\t]+)?(?:export[ \\t]+)?(${SECRET_NAME})[ \\t]*=[ \\t]*["']?([^\\s"'#]+)`, "gm")
// 2) Código (`const API_TOKEN = "…"`) e YAML/JSON/objeto (`API_TOKEN: "…"`): só valor entre aspas com cara de token.
//    Nomes como STORAGE_KEY = "revocast:voting:v2" são comuns e não são segredo.
const ASSIGN_CODE = new RegExp(`(?:\\b(?:const|let|var)[ \\t]+(${SECRET_NAME})[ \\t]*=|(?:^|[{,])[ \\t]*["']?(${SECRET_NAME})["']?[ \\t]*:)[ \\t]*["'\`]([^"'\`\\s]+)["'\`]`, "gm")
const TOKEN_LIKE = /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9_\-+/=.]{16,}$/
const PLACEHOLDER = /^(?:<.*>|\$\{.*\}|\$[A-Z_]+|x{3,}|\*{3,}|\.{3,}|changeme|your[-_].*|seu[-_].*|sua[-_].*|example.*|exemplo.*|process\.env.*|import\.meta.*)$/i

// Código de votação no formato de scripts/vote-code.mjs (sem I, O, 0 e 1). O site aceita minúsculas (toUpperCase),
// então a busca também ignora maiúsculas/minúsculas.
export const VOTE_CODE = /\bRV-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}\b/gi
/** A partir de quantos códigos distintos num mesmo arquivo isso deixa de ser exemplo e vira lista vazada. */
export const VOTE_CODE_LIST_THRESHOLD = 5

function lineAt(text, index) {
  const start = text.lastIndexOf("\n", index) + 1
  const end = text.indexOf("\n", index)
  return text.slice(start, end === -1 ? undefined : end)
}
const allowed = (text, index, rule) => lineAt(text, index).includes(`${ALLOW_MARKER}:${rule}`)

/** Varre um texto e devolve os achados. Função pura: os testes chamam diretamente. */
export function scanText(file, text) {
  const findings = []
  for (const { rule, regex, message } of SECRET_PATTERNS) {
    for (const match of text.matchAll(regex)) {
      if (allowed(text, match.index, rule)) continue
      findings.push({ file, line: lineOf(text, match.index), rule, message: `${message} em texto puro` })
    }
  }
  const seen = new Set()
  const assignments = [
    ...[...text.matchAll(ASSIGN_ENV)].map((m) => ({ index: m.index, name: m[1], value: m[2], ok: (v) => v.length >= 8 })),
    ...[...text.matchAll(ASSIGN_CODE)].map((m) => ({ index: m.index, name: m[1] ?? m[2], value: m[3], ok: (v) => TOKEN_LIKE.test(v) })),
  ]
  for (const { index, name, value, ok } of assignments) {
    const at = index + text.slice(index).indexOf(name)
    const line = lineOf(text, at)
    if (!ok(value) || PLACEHOLDER.test(value) || seen.has(line) || allowed(text, at, "secret-assignment")) continue
    seen.add(line)
    findings.push({ file, line, rule: "secret-assignment", message: `${name} com valor preenchido` })
  }
  const codes = new Set([...text.matchAll(VOTE_CODE)].map((m) => m[0].toUpperCase()))
  if (codes.size >= VOTE_CODE_LIST_THRESHOLD) {
    findings.push({ file, rule: "vote-code-list", message: `${codes.size} códigos de votação em texto puro (a lista deve ficar só em private/)` })
  }
  return findings
}

/** Arquivos que nunca devem estar no Git, mesmo que tenham sido forçados apesar do .gitignore. */
export function checkForbiddenTracked(tracked) {
  return tracked
    .filter((file) => (/(^|\/)\.env(\..+)?$/.test(file) && !file.endsWith(".env.example")) || file.startsWith("private/"))
    .map((file) => ({ file, rule: "forbidden-file", message: "arquivo privado versionado (.env ou private/); remova do Git e troque o segredo" }))
}

/**
 * Separa a saída de `git log -p --format=commit:%h` em blocos (commit, arquivo, linhas adicionadas).
 * Função pura para os testes.
 */
export function parseAddedLines(patch) {
  const blocks = []
  let commit = "?"
  let current = null
  for (const line of patch.split("\n")) {
    if (line.startsWith("commit:")) commit = line.slice(7).trim()
    else if (line.startsWith("+++ ")) {
      const path = line.slice(4).replace(/^b\//, "")
      current = path === "/dev/null" ? null : { commit, file: path, lines: [] }
      if (current) blocks.push(current)
    } else if (current && line.startsWith("+")) current.lines.push(line.slice(1))
    else if (line.startsWith("diff --git")) current = null
  }
  return blocks
}

/**
 * Argumentos do git log para um intervalo: "a..b" ou "<sha>@new" (commits ainda fora de qualquer branch remota).
 * Só aceita hashes e nomes de ref simples: nada que o git possa interpretar como opção.
 */
export function rangeArgs(range) {
  const ref = "[0-9A-Za-z][0-9A-Za-z._/-]*"
  if (new RegExp(`^${ref}@new$`).test(range)) return [range.slice(0, -4), "--not", "--remotes"]
  if (new RegExp(`^${ref}\\.\\.${ref}$`).test(range)) return [range]
  throw new Error(`intervalo inválido: ${range}`)
}

/** Varre as linhas adicionadas num intervalo de commits (ex.: origin/v3..HEAD). */
export function scanRange(range, cwd = root) {
  const args = rangeArgs(range)
  let patch
  try {
    patch = execFileSync("git", ["log", "-p", "--no-color", "--no-ext-diff", "--format=commit:%h", ...args, "--"], {
      cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
    })
  } catch {
    throw new Error(`não foi possível ler os commits de ${range}`)
  }
  const findings = []
  for (const block of parseAddedLines(patch)) {
    for (const f of scanText(block.file, block.lines.join("\n"))) {
      findings.push({ ...f, file: `${block.commit}:${f.file}`, line: undefined, message: `${f.message} (no histórico: o commit ${block.commit} publicaria isto mesmo que o arquivo atual esteja limpo)` })
    }
  }
  return findings
}

export function run(argv = process.argv.slice(2)) {
  const rangeIndex = argv.indexOf("--range")
  const ranges = rangeIndex === -1 ? [] : argv.slice(rangeIndex + 1).filter((r) => !r.startsWith("--"))
  const files = listRepoFiles()
  const findings = [...checkForbiddenTracked(listTrackedFiles())]
  let checked = 0
  for (const file of files) {
    const text = readText(file)
    if (text === null) continue
    checked += 1
    findings.push(...scanText(file, text))
  }
  for (const range of ranges) findings.push(...scanRange(range))
  return report("check-doc-secrets", findings, { checked, minChecked: 1 })
}

if (isMain(import.meta.url)) main("check-doc-secrets", run)
