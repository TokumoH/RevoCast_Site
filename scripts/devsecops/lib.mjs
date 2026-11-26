// Utilitários compartilhados pelas verificações DevSecOps (Pure Fabrication: nenhum domínio do site depende disto).
// Sem dependências externas: só módulos nativos do Node, para não aumentar a superfície de cadeia de suprimentos.
import { execFileSync } from "node:child_process"
import { lstatSync, readFileSync } from "node:fs"
import { dirname, extname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")

const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".bmp",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".mp3", ".mp4", ".webm", ".wav", ".ogg",
  ".pdf", ".zip", ".gz", ".tgz",
])

/** Só arquivos comuns: apagados, pastas e symlinks (ex.: node_modules apontando para fora) ficam de fora. */
function isRegularFile(path) {
  try {
    return lstatSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * Arquivos que podem ir para o repositório: os versionados e os novos que o .gitignore não exclui.
 * Sem Git disponível, lança erro: verificação de segurança não passa por omissão.
 */
export function listRepoFiles(cwd = root) {
  return gitFiles(["ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd).filter((file) => isRegularFile(resolve(cwd, file)))
}

/** Arquivos que o Git já versiona (para checar o que foi forçado apesar do .gitignore). */
export const listTrackedFiles = (cwd = root) => gitFiles(["ls-files", "-z"], cwd)

function gitFiles(args, cwd) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean)
  } catch {
    throw new Error("não foi possível listar os arquivos com o Git (rode dentro do repositório, com git instalado)")
  }
}

export const isBinaryPath = (file) => BINARY_EXTENSIONS.has(extname(file).toLowerCase())

/** Lê o arquivo como texto; devolve null para binários (extensão conhecida ou byte nulo). */
export function readText(file, cwd = root) {
  if (isBinaryPath(file)) return null
  const buffer = readFileSync(resolve(cwd, file))
  if (buffer.includes(0)) return null
  return buffer.toString("utf8")
}

/** Número da linha (1-based) de um índice dentro do texto. */
export const lineOf = (text, index) => text.slice(0, index).split("\n").length

/**
 * Troca comentários (// e /* *\/) por espaços do mesmo tamanho: as regras não são enganadas por código comentado
 * e os números de linha continuam certos. "https://" não é tratado como comentário (tem ":" antes das barras).
 */
export function stripComments(source) {
  const blank = (match) => match.replace(/[^\n]/g, " ")
  return source
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[^:"'`\\])(\/\/[^\n]*)/gm, (_m, before, comment) => before + blank(comment))
}

/**
 * Texto dos argumentos de uma chamada, do "(" em openIndex até o ")" correspondente (atravessa linhas).
 * Contagem simples de parênteses; parêntese dentro de string pode encurtar o trecho (limite aceito).
 */
export function callArgs(text, openIndex) {
  let depth = 0
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === "(") depth += 1
    else if (text[i] === ")" && --depth === 0) return text.slice(openIndex + 1, i)
  }
  return text.slice(openIndex + 1)
}

/** Todas as chamadas cujo nome casa com calleePattern (fonte de regex), com o índice e o texto dos argumentos. */
export function findCalls(text, calleePattern) {
  const calls = []
  for (const m of text.matchAll(new RegExp(`(?:${calleePattern})\\s*\\(`, "g"))) {
    const open = m.index + m[0].length - 1
    calls.push({ index: m.index, callee: m[0].slice(0, -1).trim(), args: callArgs(text, open) })
  }
  return calls
}

/**
 * Imprime o resultado padronizado e devolve o código de saída.
 * findings: [{ file, line?, rule, message }]
 * minChecked: abaixo disso a verificação reprova (não ter lido nada não é "nenhum problema").
 */
export function report(name, findings, { checked, minChecked = 0 } = {}) {
  if (checked !== undefined && checked < minChecked) {
    findings = [...findings, { file: "(repositório)", rule: "nothing-checked", message: `só ${checked} item(ns) verificado(s); esperado ao menos ${minChecked}` }]
  }
  if (findings.length === 0) {
    console.log(`✔ ${name}: nenhum problema${checked === undefined ? "" : ` (${checked} itens verificados)`}.`)
    return 0
  }
  console.error(`✖ ${name}: ${findings.length} problema(s) encontrado(s).`)
  for (const f of findings) {
    const where = f.line ? `${f.file}:${f.line}` : f.file
    console.error(`  - [${f.rule}] ${where} — ${f.message}`)
  }
  return 1
}

/** true quando o módulo foi executado diretamente (node arquivo.mjs), e não importado por um teste. */
export const isMain = (metaUrl) => process.argv[1] && resolve(process.argv[1]) === fileURLToPath(metaUrl)

/** Executa a verificação pela linha de comando; erro inesperado reprova (exit 1) com mensagem legível. */
export function main(name, run) {
  try {
    process.exit(run())
  } catch (error) {
    console.error(`✖ ${name}: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
