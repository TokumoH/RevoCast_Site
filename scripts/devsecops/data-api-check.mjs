#!/usr/bin/env node
// data-api:check: confere o caminho dos dados entre navegador, função serverless e serviços externos.
// - o bundle do navegador (src/, index.html, public/*.js, vite.config) não pode ler segredos nem variáveis de servidor;
// - o servidor (api/) só cita hosts aprovados, e o navegador só consulta hosts aprovados;
// - sem sinks de XSS nem SQL montado por interpolação;
// - o arquivo público de hashes da votação tem formato válido, e os códigos em texto puro ficam fora do Git.
// Limites: análise estática por padrões; URL montada em tempo de execução é acusada como "host-dynamic" quando literal
// com ${...}, mas uma URL vinda de variável no navegador não é seguida.
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { findCalls, isMain, lineOf, listRepoFiles, main, readText, report, root, stripComments } from "./lib.mjs"
import { VOTE_CODE } from "./check-doc-secrets.mjs"

/** Hosts que o código pode consultar. Ampliar exige revisão de privacidade e de cota. */
export const ALLOWED_FETCH_HOSTS = new Set(["www.googleapis.com"])
/** Variáveis que o Vite expõe ao navegador sem prefixo VITE_ e que não são segredo. */
const VITE_BUILTIN_ENV = new Set(["BASE_URL", "MODE", "DEV", "PROD", "SSR"])
/** URLs http:// que são identificadores (namespaces) ou desenvolvimento local, não tráfego inseguro. */
const INSECURE_URL_ALLOW = [/^http:\/\/www\.w3\.org\//, /^http:\/\/localhost(?::\d+)?/, /^http:\/\/127\.0\.0\.1(?::\d+)?/]
const SECRET_NAME = /(KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE)/
/**
 * Chamadas do navegador que enviam ou buscam dados na rede. `new URL` entra porque é o jeito comum de montar o
 * endereço de um fetch (`fetch(new URL(...))`, ou guardado numa variável); `new URL(caminho, base)` relativo não é
 * acusado. Fora de propósito: `window.open` (navegação, como um link). `XMLHttpRequest.open` não é seguido.
 */
const NETWORK_CALLS = String.raw`\bfetch|\bnew\s+URL|\bnew\s+Request|navigator\.sendBeacon|\bnew\s+WebSocket|\bnew\s+EventSource`
/** Arquivos que o Vite usa para montar o bundle: configuração errada embute segredo no site. */
const BUNDLE_CONFIG = /^vite\.config\.[cm]?[jt]s$/

const isCode = (file) => /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file) && !/\.test\.(ts|tsx|mjs|js)$/.test(file)
const isClient = (file) => (file.startsWith("src/") && isCode(file)) || file === "index.html" || (file.startsWith("public/") && /\.m?js$/.test(file))
const isServer = (file) => file.startsWith("api/") && isCode(file)
const hostOf = (url) => {
  try {
    return new URL(url.startsWith("//") ? `https:${url}` : url).host
  } catch {
    return null
  }
}

/** Regras para o código do navegador (vai inteiro para o bundle público). */
export function checkClientSource(file, source) {
  const text = stripComments(source)
  const findings = []
  const add = (rule, message, index) => findings.push({ file, line: lineOf(text, index), rule, message })
  for (const m of text.matchAll(/process\.env\b/g)) add("client-process-env", "process.env no navegador: segredo de servidor não existe aqui (e não deve existir)", m.index)
  const envNames = [
    ...[...text.matchAll(/import\.meta\.env\.([A-Za-z0-9_]+)/g)].map((m) => [m[1], m.index]),
    ...[...text.matchAll(/import\.meta\.env\[\s*["'`]([A-Za-z0-9_]+)["'`]\s*\]/g)].map((m) => [m[1], m.index]),
    ...[...text.matchAll(/\{([^}]+)\}\s*=\s*import\.meta\.env\b/g)].flatMap((m) => m[1].split(",").map((p) => [p.split(":")[0].trim(), m.index])),
  ]
  for (const [name, index] of envNames) {
    if (!name || VITE_BUILTIN_ENV.has(name)) continue
    if (!name.startsWith("VITE_")) add("client-env-not-exposed", `${name} não tem prefixo VITE_ e chega vazio ao navegador`, index)
    else if (SECRET_NAME.test(name)) add("client-secret-env", `${name} parece segredo e seria embutido no bundle público`, index)
  }
  const sinks = [
    [/dangerouslySetInnerHTML/g, "dangerouslySetInnerHTML"],
    [/\.(?:inner|outer)HTML\s*\+?=(?!=)/g, "innerHTML/outerHTML ="],
    [/\.insertAdjacentHTML\s*\(/g, "insertAdjacentHTML"],
    [/document\.write(?:ln)?\s*\(/g, "document.write"],
    [/\beval\s*\(/g, "eval"],
    [/\bnew\s+Function\s*\(/g, "new Function"],
    [/\bset(?:Timeout|Interval)\s*\(\s*["'`]/g, "setTimeout/setInterval com texto"],
  ]
  for (const [regex, label] of sinks) for (const m of text.matchAll(regex)) add("xss-sink", `${label}: dado vindo de API ou de usuário pode virar script`, m.index)
  // Hosts consultados pelo navegador: toda URL literal (absoluta ou //host) dentro dos argumentos de chamadas de rede.
  for (const call of findCalls(text, NETWORK_CALLS)) {
    for (const m of call.args.matchAll(/["'`]((?:https?:)?\/\/[^"'`\s]+)["'`]/g)) {
      if (m[1].includes("${")) add("host-dynamic", `${call.callee}(...) com host montado em tempo de execução; não dá para conferir`, call.index)
      else if (!ALLOWED_FETCH_HOSTS.has(hostOf(m[1]))) add("host-not-allowed", `${call.callee}(...) consulta ${hostOf(m[1]) ?? "host inválido"}, fora de ALLOWED_FETCH_HOSTS`, call.index)
    }
  }
  return findings
}

/** Regras para a função serverless: qualquer URL literal citada no servidor precisa ser de host aprovado. */
export function checkServerSource(file, source) {
  const text = stripComments(source)
  const findings = []
  for (const m of text.matchAll(/["'`]((?:https?:)?\/\/[^"'`\s]+)["'`]/g)) {
    if (m[1].includes("${")) findings.push({ file, line: lineOf(text, m.index), rule: "host-dynamic", message: "URL com host montado em tempo de execução; não dá para conferir contra ALLOWED_FETCH_HOSTS" })
    else if (!ALLOWED_FETCH_HOSTS.has(hostOf(m[1]))) findings.push({ file, line: lineOf(text, m.index), rule: "host-not-allowed", message: `cita ${hostOf(m[1]) ?? "host inválido"}, fora de ALLOWED_FETCH_HOSTS` })
  }
  return findings
}

/** Regras comuns a navegador e servidor: http inseguro e SQL interpolado. */
export function checkDataFlow(file, source) {
  const text = stripComments(source)
  const findings = []
  const add = (rule, message, index) => findings.push({ file, line: lineOf(text, index), rule, message })
  for (const m of text.matchAll(/["'`(=\s](http:\/\/[^"'`\s)>]+)/g)) {
    // Só o host vai para o log: a URL pode carregar usuário e senha.
    if (!INSECURE_URL_ALLOW.some((allow) => allow.test(m[1]))) add("insecure-url", `URL sem HTTPS para ${hostOf(m[1]) ?? "host inválido"}`, m.index)
  }
  // Só a forma de uma instrução SQL (SELECT … FROM, INSERT INTO, UPDATE x SET, DELETE FROM), para não acusar texto de
  // interface como `Delete ${name}?` ou `Update ${n} votos`.
  const sqlShape = /\bSELECT\b[^`]*\bFROM\b|\bINSERT\s+INTO\b|\bUPDATE\b[^`]*\bSET\b|\bDELETE\s+FROM\b/i
  for (const m of text.matchAll(/`[^`]*\$\{[^`]*`/g)) {
    const shape = m[0].match(sqlShape)
    if (shape) add("sql-interpolation", `SQL (${shape[0].split(/\s+/)[0].toUpperCase()}) montado com interpolação; use consulta parametrizada`, m.index)
  }
  return findings
}

/** Configuração do Vite: `define` com process.env ou `envPrefix` diferente de VITE_ embutem segredo no bundle. */
export function checkBundleConfig(file, source) {
  const text = stripComments(source)
  const findings = []
  const define = text.match(/\bdefine\s*:\s*\{[\s\S]*?process\.env/)
  if (define) findings.push({ file, line: lineOf(text, define.index), rule: "bundle-env-leak", message: "define com process.env embute a variável no bundle público" })
  const prefix = text.match(/\benvPrefix\s*:/)
  if (prefix) findings.push({ file, line: lineOf(text, prefix.index), rule: "bundle-env-leak", message: "envPrefix alterado: variáveis sem VITE_ podem ir para o navegador; revise" })
  const loadEnv = text.match(/loadEnv\([^)]*,\s*["'`]{2}\s*\)/)
  if (loadEnv) findings.push({ file, line: lineOf(text, loadEnv.index), rule: "bundle-env-leak", message: "loadEnv com prefixo vazio carrega todas as variáveis, inclusive segredos" })
  return findings
}

/** O .env.example só documenta nomes: valores de segredo ficam vazios. */
export function checkEnvExample(text, file = ".env.example") {
  const findings = []
  // [ \t]* em vez de \s*: \s também casa a quebra de linha e leria o valor da linha seguinte.
  for (const m of text.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Z0-9_]+)[ \t]*=[ \t]*(.*)$/gm)) {
    const [, name] = m
    const value = m[2].replace(/\s+#.*$/, "").replace(/^#.*$/, "").trim().replace(/^(["'])(.*)\1$/, "$2")
    if (name.startsWith("VITE_") && SECRET_NAME.test(name)) {
      findings.push({ file, line: lineOf(text, m.index), rule: "client-secret-env", message: `${name} seria embutido no bundle público` })
    }
    if (SECRET_NAME.test(name) && value !== "") {
      findings.push({ file, line: lineOf(text, m.index), rule: "env-example-value", message: `${name} preenchido no exemplo; deixe vazio` })
    }
  }
  return findings
}

/**
 * public/vote-code-hashes.json: lista de SHA-256 em hexadecimal, sem repetição.
 * Confere o formato; não torna os códigos difíceis de adivinhar (veja os riscos na VER-002).
 */
export function checkVoteHashes(text, file = "public/vote-code-hashes.json") {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return [{ file, rule: "vote-hashes-json", message: "JSON inválido" }]
  }
  if (!Array.isArray(data)) return [{ file, rule: "vote-hashes-shape", message: "deve ser uma lista de hashes" }]
  const findings = []
  const bad = data.filter((v) => typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v))
  if (bad.length) findings.push({ file, rule: "vote-hashes-shape", message: `${bad.length} item(ns) que não são SHA-256 hexadecimal` })
  if (new Set(data).size !== data.length) findings.push({ file, rule: "vote-hashes-duplicate", message: "hashes repetidos" })
  return findings
}

/** Caminhos que precisam ficar fora do Git, e por quê. */
export const MUST_BE_IGNORED = [
  ["private/vote-codes.txt", "códigos de votação em texto puro"],
  [".env", "variáveis de ambiente locais"],
  [".env.local", "variáveis de ambiente locais"],
]

/**
 * Confere com as regras reais do Git (inclui negações como `!private/x` e variações como `/private/`).
 * isIgnored: (caminho) => boolean, injetável nos testes.
 */
export function checkIgnored(isIgnored) {
  return MUST_BE_IGNORED
    .filter(([path]) => !isIgnored(path))
    .map(([path, why]) => ({ file: ".gitignore", rule: "gitignore", message: `${path} não está ignorado (${why})` }))
}

/** Pergunta ao Git se o caminho é ignorado, mesmo que o arquivo não exista. */
export function gitIgnores(path, cwd = root) {
  try {
    execFileSync("git", ["check-ignore", "-q", "--no-index", path], { cwd, stdio: "ignore" })
    return true
  } catch (error) {
    if (error.status === 1) return false
    throw new Error("não foi possível consultar o .gitignore com git check-ignore")
  }
}

/** Nenhum arquivo publicado em public/ pode conter código de votação em texto puro. */
export function checkPublicVoteCodes(file, text) {
  return new RegExp(VOTE_CODE.source, "i").test(text)
    ? [{ file, rule: "public-vote-code", message: "código de votação em texto puro dentro de public/ (vai para o site)" }]
    : []
}

export function run() {
  const files = listRepoFiles()
  const findings = []
  let checked = 0
  for (const file of files) {
    const client = isClient(file)
    const server = isServer(file)
    const inPublic = file.startsWith("public/")
    const bundleConfig = BUNDLE_CONFIG.test(file)
    if (!client && !server && !inPublic && !bundleConfig) continue
    const text = readText(file)
    if (text === null) continue
    checked += 1
    if (client) findings.push(...checkClientSource(file, text))
    if (server) findings.push(...checkServerSource(file, text))
    if (client || server) findings.push(...checkDataFlow(file, text))
    if (inPublic) findings.push(...checkPublicVoteCodes(file, text))
    if (bundleConfig) findings.push(...checkBundleConfig(file, text))
  }
  const read = (file) => (existsSync(resolve(root, file)) ? readFileSync(resolve(root, file), "utf8") : null)
  const envExample = read(".env.example")
  if (envExample !== null) findings.push(...checkEnvExample(envExample))
  const hashes = read("public/vote-code-hashes.json")
  if (hashes !== null) findings.push(...checkVoteHashes(hashes))
  findings.push(...checkIgnored((path) => gitIgnores(path)))
  return report("data-api:check", findings, { checked, minChecked: 1 })
}

if (isMain(import.meta.url)) main("data-api:check", run)
