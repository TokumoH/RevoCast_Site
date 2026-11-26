// Utilitários compartilhados pelas verificações DevSecOps (Pure Fabrication: nenhum domínio do site depende disto).
// Sem dependências externas: só módulos nativos do Node, para não aumentar a superfície de cadeia de suprimentos.
import { execFileSync } from "node:child_process"
import { lstatSync, readFileSync, realpathSync } from "node:fs"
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
 * e os números de linha continuam certos. Máquina de estados que pula strings ('…', "…"), template literals (`…`,
 * inclusive ${…} aninhado) e literais de regex, para que "*\/*" ou "a //b" dentro de string não apaguem código.
 * A detecção de regex é heurística (barra depois de operador, "(", ",", "=", ":", "[", "!", "&", "|", "?", "{",
 * "}", ";" ou de return/typeof/case); limite aceito para análise estática.
 */
export function stripComments(source) {
  const out = source.split("")
  const n = source.length
  const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " " }
  // Sem "<" e ">": em JSX, `</a>` não é regex. Regex logo depois de ")" (ex.: `if (x) /re/.test(s)`) é lido como
  // divisão; os dois casos são raros e ficam como limite conhecido.
  const regexBefore = /(?:^|[(,=:[!&|?{};+\-*%~^]|\breturn|\btypeof|\bcase|\bdo|\belse|\bin|\bof)\s*$/
  // Pilha de contexto: "code" ou "tpl" (dentro de template); profundidade de chaves por ${ aberto.
  const stack = [{ mode: "code", braces: 0 }]
  let i = 0
  while (i < n) {
    const top = stack[stack.length - 1]
    const c = source[i]
    const next = source[i + 1]
    if (top.mode === "tpl") {
      if (c === "\\") { i += 2; continue }
      if (c === "`") { stack.pop(); i += 1; continue }
      if (c === "$" && next === "{") { stack.push({ mode: "code", braces: 0 }); i += 2; continue }
      i += 1
      continue
    }
    // mode "code"
    if (c === "/" && next === "/") {
      const end = source.indexOf("\n", i)
      const stop = end === -1 ? n : end
      blank(i, stop)
      i = stop
      continue
    }
    if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2)
      const stop = end === -1 ? n : end + 2
      blank(i, stop)
      i = stop
      continue
    }
    if (c === "'" || c === '"') {
      let j = i + 1
      while (j < n && source[j] !== c && source[j] !== "\n") j += source[j] === "\\" ? 2 : 1
      i = j + 1
      continue
    }
    if (c === "`") { stack.push({ mode: "tpl", braces: 0 }); i += 1; continue }
    if (c === "{") { top.braces += 1; i += 1; continue }
    if (c === "}") {
      if (top.braces === 0 && stack.length > 1) { stack.pop(); i += 1; continue } // fecha ${ … }
      top.braces -= 1
      i += 1
      continue
    }
    if (c === "/" && regexBefore.test(source.slice(Math.max(0, i - 12), i))) {
      let j = i + 1
      let inClass = false
      while (j < n && source[j] !== "\n") {
        if (source[j] === "\\") { j += 2; continue }
        if (source[j] === "[") inClass = true
        else if (source[j] === "]") inClass = false
        else if (source[j] === "/" && !inClass) break
        j += 1
      }
      i = j + 1
      continue
    }
    i += 1
  }
  return out.join("")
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
export function isMain(metaUrl) {
  if (!process.argv[1]) return false
  const real = (path) => {
    try {
      return realpathSync(path)
    } catch {
      return resolve(path)
    }
  }
  // realpath dos dois lados: chamada por symlink (ou letra de drive diferente no Windows) também executa.
  const same = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b)
  return same(real(process.argv[1]), real(fileURLToPath(metaUrl)))
}

/** Executa a verificação pela linha de comando; erro inesperado reprova (exit 1) com mensagem legível. */
export function main(name, run) {
  try {
    process.exit(run())
  } catch (error) {
    console.error(`✖ ${name}: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
