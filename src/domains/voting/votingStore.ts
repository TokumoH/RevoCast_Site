// Leitura do que a votação guardou no navegador, com recuperação de dados parcialmente corrompidos.
// Funções puras (sem localStorage): o hook useVotings faz o acesso ao armazenamento e grava a cópia de segurança.
//
// Regra principal: um item inválido nunca apaga o resto. Descarta-se só o projeto (ou a votação) que não passa na
// validação; a lista global de códigos consumidos é sempre preservada, porque perdê-la deixaria códigos já usados
// votarem de novo. Sempre que o texto salvo foge do formato esperado, os hashes SHA-256 achados nele também entram
// na lista (bloquear um hash a mais é inofensivo; deixar um código usado votar de novo, não).
import type { Project, Voting } from "./model"

export const STORAGE_KEY = "revocast:voting:sessions:v2"
export const LEGACY_STORAGE_KEY = "revocast:voting:state:v1"
/** Prefixo das cópias de segurança: `${STORAGE_KEY}:backup:<data ISO>`. */
export const BACKUP_PREFIX = `${STORAGE_KEY}:backup:`
/** Quantas cópias de segurança manter (as mais antigas são apagadas). */
export const MAX_BACKUPS = 3

export type VotingStore = { votings: Voting[]; usedCodes: string[] }

export type Discarded = {
  /** Votações descartadas inteiras (como estavam salvas). */
  votings: unknown[]
  /** Projetos descartados, com a votação de onde saíram. */
  projects: Array<{ votingId: string; project: unknown }>
}

export type ReadResult = {
  store: VotingStore
  /** true quando o formato mudou (migração): o hook grava o resultado na chave atual. */
  migrated: boolean
  /** true quando algo foi descartado ou o texto fugia do formato: o hook guarda uma cópia antes de gravar. */
  needsBackup: boolean
  /** Texto ilegível ou fora do formato (a cópia leva o texto inteiro). */
  corrupt: boolean
  discarded: Discarded
}

const SHA256_HEX = /\b[0-9a-f]{64}\b/g
const hashesIn = (text: string) => text.match(SHA256_HEX) ?? []
const unique = (codes: string[]) => [...new Set(codes)]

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
function readVoting(value: unknown, discarded: Discarded): Voting | null {
  if (!value || typeof value !== "object") return null
  const v = value as Partial<Voting>
  if (typeof v.id !== "string" || typeof v.title !== "string" || typeof v.createdAt !== "number" || !Array.isArray(v.projects)) return null
  const projects: Project[] = []
  for (const project of v.projects) {
    if (isProject(project)) projects.push(project)
    else discarded.projects.push({ votingId: v.id, project })
  }
  return { id: v.id, title: v.title, createdAt: v.createdAt, projects }
}

function readVotings(list: unknown[], discarded: Discarded): Voting[] {
  const votings: Voting[] = []
  for (const entry of list) {
    const voting = readVoting(entry, discarded)
    if (voting) votings.push(voting)
    else discarded.votings.push(entry)
  }
  return votings
}

/** Primeira versão do site: uma votação só, `{ projects, usedCodes }`. */
function fromLegacyShape(candidate: { projects?: unknown; usedCodes?: unknown }, makeId: () => string, now: number, discarded: Discarded): VotingStore {
  const list = Array.isArray(candidate.projects) ? candidate.projects : []
  const projects = list.filter(isProject)
  for (const project of list) if (!isProject(project)) discarded.projects.push({ votingId: "Votação anterior", project })
  const usedCodes = Array.isArray(candidate.usedCodes) ? candidate.usedCodes.filter(isCode) : []
  if (projects.length === 0 && usedCodes.length === 0) return { votings: [], usedCodes: [] }
  return { votings: [{ id: makeId(), title: "Votação anterior", createdAt: now, projects }], usedCodes: unique(usedCodes) }
}

/**
 * Interpreta o que está salvo. `current` é o texto da chave atual; `legacy`, o da chave da primeira versão do site.
 * `makeId` e `now` são injetados (testes determinísticos).
 */
export function parseVotingStore(current: string | null, legacy: string | null, makeId: () => string, now: number): ReadResult {
  const discarded: Discarded = { votings: [], projects: [] }
  let corrupt = false
  const result = (store: VotingStore, migrated: boolean): ReadResult => {
    // Fora do formato: junta os hashes do texto (mesmo os de uma votação descartada ou de um campo com nome errado).
    const usedCodes = corrupt && current ? unique([...store.usedCodes, ...hashesIn(current)]) : store.usedCodes
    return {
      store: { ...store, usedCodes },
      migrated,
      needsBackup: corrupt || discarded.votings.length > 0 || discarded.projects.length > 0,
      corrupt,
      discarded,
    }
  }

  if (current) {
    let parsed: unknown
    try {
      parsed = JSON.parse(current)
    } catch {
      // Texto ilegível (ex.: gravação interrompida): as votações não são recuperáveis; os códigos usados, sim.
      corrupt = true
      return result({ votings: [], usedCodes: [] }, true)
    }
    if (Array.isArray(parsed)) {
      // Formato intermediário: lista de votações, cada uma com seus códigos; vira a lista global de códigos.
      // Os códigos de TODAS as entradas contam, inclusive de uma votação descartada.
      const usedCodes = parsed.flatMap((entry) => {
        const codes = entry && typeof entry === "object" ? (entry as { usedCodes?: unknown }).usedCodes : undefined
        return Array.isArray(codes) ? codes.filter(isCode) : []
      })
      return result({ votings: readVotings(parsed, discarded), usedCodes: unique(usedCodes) }, true)
    }
    if (parsed && typeof parsed === "object") {
      const candidate = parsed as { votings?: unknown; usedCodes?: unknown; projects?: unknown }
      // Formato da primeira versão gravado na chave atual: migra como "Votação anterior".
      if (candidate.votings === undefined && candidate.projects !== undefined) {
        corrupt = true
        return result(fromLegacyShape(candidate, makeId, now, discarded), true)
      }
      // Formato atual. Qualquer objeto nesta chave é tratado aqui: nunca cai na migração antiga, que devolveria vazio
      // e faria a próxima gravação apagar tudo. Campo ausente ou que não é lista = fora do formato.
      if (!Array.isArray(candidate.votings) || !Array.isArray(candidate.usedCodes)) corrupt = true
      const votings = Array.isArray(candidate.votings) ? readVotings(candidate.votings, discarded) : []
      const usedCodes = Array.isArray(candidate.usedCodes) ? unique(candidate.usedCodes.filter(isCode)) : []
      return result({ votings, usedCodes }, corrupt)
    }
    // JSON válido que não é objeto nem lista (ex.: o store gravado como texto duas vezes): os hashes estão no texto.
    corrupt = true
    return result({ votings: [], usedCodes: [] }, true)
  }

  // Migra a votação única criada pela primeira versão do site sem perder votos nem códigos consumidos.
  // A chave antiga nunca é sobrescrita nem apagada, por isso não precisa de cópia.
  if (!legacy) return result({ votings: [], usedCodes: [] }, false)
  let old: unknown
  try {
    old = JSON.parse(legacy)
  } catch {
    const codes = unique(hashesIn(legacy))
    return result({ votings: [], usedCodes: codes }, codes.length > 0)
  }
  if (!old || typeof old !== "object") return result({ votings: [], usedCodes: [] }, false)
  const store = fromLegacyShape(old as { projects?: unknown; usedCodes?: unknown }, makeId, now, { votings: [], projects: [] })
  return result(store, store.votings.length > 0 || store.usedCodes.length > 0)
}

/**
 * Conteúdo da cópia de segurança. Texto ilegível ou fora do formato: o texto inteiro (é o único jeito de recuperar).
 * Senão, só o que foi descartado e os códigos usados: pequena, para caber mesmo com o armazenamento quase cheio
 * (o original com as imagens pode ter vários MB).
 */
export function backupContent(current: string, read: ReadResult, now: number): string {
  if (read.corrupt) return current
  return JSON.stringify({ savedAt: new Date(now).toISOString(), usedCodes: read.store.usedCodes, discarded: read.discarded })
}

/** Junta dois conjuntos de códigos usados sem repetir (ordem: os de `a` primeiro). */
export const mergeCodes = (a: string[], b: string[]) => unique([...a, ...b])

/** Texto para gravar: `usedCodes` primeiro, para que uma gravação interrompida perca por último os códigos usados. */
export const serializeStore = (store: VotingStore) => JSON.stringify({ usedCodes: store.usedCodes, votings: store.votings })
