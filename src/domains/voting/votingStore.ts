// Leitura do que a votação guardou no navegador, com recuperação de dados parcialmente corrompidos.
// Função pura (sem localStorage): o hook useVotings faz o acesso ao armazenamento e grava a cópia de segurança.
//
// Regra principal: um item inválido nunca apaga o resto. Descarta-se só o projeto (ou a votação) que não passa na
// validação; a lista global de códigos consumidos é sempre preservada, porque perdê-la deixaria códigos já usados
// votarem de novo.
import type { Project, Voting } from "./model"

export const STORAGE_KEY = "revocast:voting:sessions:v2"
export const LEGACY_STORAGE_KEY = "revocast:voting:state:v1"
/** Prefixo das cópias de segurança: `${STORAGE_KEY}:backup:<data ISO>`. */
export const BACKUP_PREFIX = `${STORAGE_KEY}:backup:`

export type VotingStore = { votings: Voting[]; usedCodes: string[] }

export type ReadResult = {
  store: VotingStore
  /** true quando o formato mudou (migração): o hook grava o resultado na chave atual. */
  migrated: boolean
  /** true quando algo foi descartado ou o texto não era JSON: o hook guarda o texto original antes de gravar. */
  needsBackup: boolean
  /** O que foi descartado, para o aviso no console. */
  dropped: { votings: number; projects: number; corrupt: boolean }
}

const SHA256_HEX = /\b[0-9a-f]{64}\b/g

export function isProject(value: unknown): value is Project {
  if (!value || typeof value !== "object") return false
  const p = value as Partial<Project>
  return typeof p.id === "number" && typeof p.name === "string" &&
    typeof p.image === "string" && typeof p.votes === "number" && Number.isFinite(p.votes) && p.votes >= 0
}

const isCode = (value: unknown): value is string => typeof value === "string"

/**
 * Valida uma votação mantendo só os projetos válidos. Devolve null quando o "esqueleto" da votação (id, título, data,
 * lista de projetos) é inválido: sem id não dá para referenciar a votação.
 */
function readVoting(value: unknown, dropped: ReadResult["dropped"]): Voting | null {
  if (!value || typeof value !== "object") return null
  const v = value as Partial<Voting>
  if (typeof v.id !== "string" || typeof v.title !== "string" || typeof v.createdAt !== "number" || !Array.isArray(v.projects)) return null
  const projects = v.projects.filter(isProject)
  dropped.projects += v.projects.length - projects.length
  return { id: v.id, title: v.title, createdAt: v.createdAt, projects }
}

function readVotings(list: unknown[], dropped: ReadResult["dropped"]): Voting[] {
  const votings: Voting[] = []
  for (const entry of list) {
    const voting = readVoting(entry, dropped)
    if (voting) votings.push(voting)
    else dropped.votings += 1
  }
  return votings
}

/**
 * Interpreta o que está salvo. `current` é o texto da chave atual; `legacy`, o da chave da primeira versão do site.
 * `makeId` e `now` são injetados (testes determinísticos).
 */
export function parseVotingStore(current: string | null, legacy: string | null, makeId: () => string, now: number): ReadResult {
  const dropped = { votings: 0, projects: 0, corrupt: false }
  const result = (store: VotingStore, migrated: boolean): ReadResult => ({
    store,
    migrated,
    needsBackup: dropped.corrupt || dropped.votings > 0 || dropped.projects > 0,
    dropped,
  })

  if (current) {
    let parsed: unknown
    try {
      parsed = JSON.parse(current)
    } catch {
      // Texto corrompido (ex.: gravação interrompida): as votações não são recuperáveis, mas os códigos consumidos são
      // hashes SHA-256 em hexadecimal e podem ser achados no texto. Bloquear um hash a mais é inofensivo; deixar um
      // código usado votar de novo, não.
      dropped.corrupt = true
      return result({ votings: [], usedCodes: [...new Set(current.match(SHA256_HEX) ?? [])] }, true)
    }
    if (Array.isArray(parsed)) {
      // Formato intermediário: lista de votações, cada uma com seus códigos; vira a lista global de códigos.
      const usedCodes = parsed.flatMap((entry) => {
        const codes = entry && typeof entry === "object" ? (entry as { usedCodes?: unknown }).usedCodes : undefined
        return Array.isArray(codes) ? codes.filter(isCode) : []
      })
      return result({ votings: readVotings(parsed, dropped), usedCodes: [...new Set(usedCodes)] }, true)
    }
    if (parsed && typeof parsed === "object") {
      // Formato atual. Qualquer objeto nesta chave é tratado aqui: nunca cai na migração antiga, que devolveria vazio
      // e faria a próxima gravação apagar tudo.
      const candidate = parsed as { votings?: unknown; usedCodes?: unknown }
      const votings = Array.isArray(candidate.votings) ? readVotings(candidate.votings, dropped) : []
      if (!Array.isArray(candidate.votings) && candidate.votings !== undefined) dropped.corrupt = true
      const usedCodes = Array.isArray(candidate.usedCodes) ? [...new Set(candidate.usedCodes.filter(isCode))] : []
      return result({ votings, usedCodes }, false)
    }
    dropped.corrupt = true
    return result({ votings: [], usedCodes: [] }, true)
  }

  // Migra a votação única criada pela primeira versão do site sem perder votos nem códigos consumidos.
  if (!legacy) return result({ votings: [], usedCodes: [] }, false)
  let old: unknown
  try {
    old = JSON.parse(legacy)
  } catch {
    return result({ votings: [], usedCodes: [...new Set(legacy.match(SHA256_HEX) ?? [])] }, false)
  }
  if (!old || typeof old !== "object") return result({ votings: [], usedCodes: [] }, false)
  const candidate = old as { projects?: unknown; usedCodes?: unknown }
  const projects = Array.isArray(candidate.projects) ? candidate.projects.filter(isProject) : []
  const usedCodes = Array.isArray(candidate.usedCodes) ? candidate.usedCodes.filter(isCode) : []
  if (projects.length === 0 && usedCodes.length === 0) return result({ votings: [], usedCodes: [] }, false)
  return result({ votings: [{ id: makeId(), title: "Votação anterior", createdAt: now, projects }], usedCodes }, true)
}
