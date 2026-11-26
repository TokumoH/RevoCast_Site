import { useCallback, useEffect, useRef, useState } from "react"
import type { Project, Voting } from "./model"
import { votingLimits } from "./data"
import { BACKUP_PREFIX, backupContent, LEGACY_STORAGE_KEY, MAX_BACKUPS, mergeCodes, parseVotingStore, serializeStore, STORAGE_KEY, type VotingStore } from "./votingStore"

let validHashesPromise: Promise<Set<string>> | null = null

/**
 * Lê o que está salvo. Se algo for descartado ou o texto fugir do formato, guarda antes uma cópia de segurança em
 * `${BACKUP_PREFIX}<data>` (só o descartado e os códigos; o texto inteiro quando estiver ilegível), mantém as
 * MAX_BACKUPS mais recentes e avisa no console; depois grava a versão limpa (uma vez só, não a cada recarga).
 */
function readStore(): VotingStore {
  let current: string | null = null
  let legacy: string | null = null
  try {
    current = localStorage.getItem(STORAGE_KEY)
    legacy = current ? null : localStorage.getItem(LEGACY_STORAGE_KEY)
  } catch {
    return { votings: [], usedCodes: [] } // armazenamento bloqueado (ex.: modo privado restrito): nada a ler nem a apagar
  }
  const now = Date.now()
  const read = parseVotingStore(current, legacy, makeId, now)
  const { store, migrated, needsBackup, discarded } = read
  if (needsBackup && current) {
    try {
      localStorage.setItem(`${BACKUP_PREFIX}${new Date(now).toISOString()}`, backupContent(current, read, now))
      pruneBackups()
    } catch {
      // Sem espaço para a cópia: não grava por cima agora; o original só é substituído na próxima ação.
      console.warn("[votação] dados salvos com problemas e sem espaço para cópia de segurança; o original continua na chave atual até a próxima gravação.")
      return store
    }
    console.warn(`[votação] dados salvos com problemas: ${discarded.votings.length} votação(ões) e ${discarded.projects.length} projeto(s) inválidos descartados${read.corrupt ? " (texto fora do formato; códigos usados recuperados do texto)" : ""}. Cópia em ${BACKUP_PREFIX}…`)
  }
  if (migrated || needsBackup) {
    try {
      localStorage.setItem(STORAGE_KEY, serializeStore(store))
    } catch {
      // Sem espaço: a próxima ação tenta de novo (persistStore avisa o usuário).
    }
  }
  return store
}

/** Mantém só as MAX_BACKUPS cópias mais recentes (o nome termina com a data ISO, então a ordem alfabética é a do tempo). */
function pruneBackups() {
  const keys = Object.keys(localStorage).filter((key) => key.startsWith(BACKUP_PREFIX)).sort()
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_BACKUPS))) localStorage.removeItem(key)
}

/** O que está salvo agora (outra aba pode ter gravado depois da última leitura desta). null se não houver ou falhar. */
function readSaved(): VotingStore | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? parseVotingStore(raw, null, makeId, Date.now()).store : null
  } catch {
    return null
  }
}

function persistStore(store: VotingStore) {
  try {
    localStorage.setItem(STORAGE_KEY, serializeStore(store))
  } catch {
    throw new Error(`Não foi possível salvar os dados neste navegador. Libere espaço ou reduza o tamanho das imagens dos projetos (as cópias de segurança em "${BACKUP_PREFIX}…" também ocupam espaço).`)
  }
}

function makeId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `voting-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function sha256(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("A validação precisa de uma conexão HTTPS. Abra o site publicado e tente novamente.")
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value.trim().toUpperCase()))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")
}

async function getValidHashes(): Promise<Set<string>> {
  if (!validHashesPromise) {
    validHashesPromise = fetch(`${import.meta.env.BASE_URL}vote-code-hashes.json`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Os códigos ainda não foram configurados. A organização precisa gerar o lote antes da votação.")
        const data: unknown = await response.json()
        if (!Array.isArray(data) || !data.every((v) => typeof v === "string")) throw new Error("A lista de códigos está inválida. Avise a organização.")
        return new Set(data as string[])
      })
      .catch((error) => { validHashesPromise = null; throw error })
  }
  return validHashesPromise
}

// A entidade principal é a votação; os códigos consumidos são globais para impedir reuso entre votações.
export function useVotings() {
  const [store, setStore] = useState<VotingStore>(readStore)
  const storeRef = useRef(store)
  const votingLock = useRef(false)
  const votings = store.votings

  const commit = useCallback((next: VotingStore) => {
    // Códigos usados gravados por outra aba nunca são apagados: une com o que está salvo antes de gravar.
    const saved = readSaved()
    const merged = saved ? { ...next, usedCodes: mergeCodes(saved.usedCodes, next.usedCodes) } : next
    // Persistir antes de atualizar a interface para não mostrar alterações que não foram salvas.
    persistStore(merged)
    storeRef.current = merged
    setStore(merged)
  }, [])

  // Outra aba gravou: atualiza esta, para a próxima ação partir do estado mais recente.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return
      const next = parseVotingStore(event.newValue, null, makeId, Date.now()).store
      storeRef.current = next
      setStore(next)
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [])

  const createVoting = useCallback((title: string) => {
    const normalizedTitle = title.trim()
    if (!normalizedTitle) throw new Error("Informe um nome para a votação.")
    const id = makeId()
    const nextVoting: Voting = { id, title: normalizedTitle.slice(0, 80), createdAt: Date.now(), projects: [] }
    commit({ ...storeRef.current, votings: [...storeRef.current.votings, nextVoting] })
    return id
  }, [commit])

  const deleteVoting = useCallback((id: string) => {
    // Os códigos já utilizados continuam consumidos mesmo quando uma votação é excluída.
    commit({ ...storeRef.current, votings: storeRef.current.votings.filter((voting) => voting.id !== id) })
  }, [commit])

  const addProject = useCallback((votingId: string) => {
    const target = storeRef.current.votings.find((voting) => voting.id === votingId)
    if (!target || target.projects.length >= votingLimits.maxProjects) return
    const nextId = Math.max(0, ...target.projects.map((project) => project.id)) + 1
    commit({
      ...storeRef.current,
      votings: storeRef.current.votings.map((voting) => voting.id !== votingId ? voting : {
        ...voting,
        projects: [...voting.projects, { id: nextId, name: "", image: "", votes: 0 }],
      }),
    })
  }, [commit])

  const editProject = useCallback((votingId: string, projectId: number, patch: Partial<Project>) => {
    commit({
      ...storeRef.current,
      votings: storeRef.current.votings.map((voting) => voting.id !== votingId ? voting : {
        ...voting,
        projects: voting.projects.map((project) => project.id === projectId ? { ...project, ...patch } : project),
      }),
    })
  }, [commit])

  const setName = useCallback((votingId: string, projectId: number, name: string) => {
    editProject(votingId, projectId, { name })
  }, [editProject])

  const setImage = useCallback((votingId: string, projectId: number, file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) return
    const reader = new FileReader()
    reader.onload = () => {
      const image = new Image()
      image.onload = () => {
        // Reduz as imagens para evitar que capas grandes excedam a capacidade do armazenamento local.
        const scale = Math.min(1, 720 / Math.max(image.naturalWidth, image.naturalHeight))
        const canvas = document.createElement("canvas")
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        const context = canvas.getContext("2d")
        if (!context) { editProject(votingId, projectId, { image: String(reader.result) }); return }
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        editProject(votingId, projectId, { image: canvas.toDataURL("image/webp", 0.78) })
      }
      image.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  }, [editProject])

  const vote = useCallback(async (votingId: string, projectId: number, inputCode: string) => {
    if (votingLock.current) throw new Error("Aguarde a validação do voto anterior.")
    votingLock.current = true
    try {
      const code = inputCode.trim().toUpperCase()
      if (!/^RV-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(code)) throw new Error("Confira o código. Exemplo: RV-ABCD-2345.")

      const codeHash = await sha256(code)
      const validHashes = await getValidHashes()
      if (!validHashes.has(codeHash)) throw new Error("Código inválido. Confira os caracteres e tente novamente.")

      // Parte do que está salvo (outra aba pode ter votado há pouco), não só do que esta aba viu.
      const currentStore = readSaved() ?? storeRef.current
      const currentVoting = currentStore.votings.find((voting) => voting.id === votingId)
      if (!currentVoting) throw new Error("Votação não encontrada. Volte à lista e entre novamente.")
      if (!currentVoting.projects.some((project) => project.id === projectId)) throw new Error("Projeto não encontrado. Atualize a página e tente novamente.")
      if (currentStore.usedCodes.includes(codeHash)) throw new Error("Este código já foi utilizado e não pode votar novamente em nenhuma votação.")

      // Voto e consumo global do código são gravados juntos no armazenamento local.
      commit({
        ...currentStore,
        votings: currentStore.votings.map((voting) => voting.id !== votingId ? voting : {
          ...voting,
          projects: voting.projects.map((project) => project.id === projectId ? { ...project, votes: project.votes + 1 } : project),
        }),
        usedCodes: [...currentStore.usedCodes, codeHash],
      })
    } finally {
      votingLock.current = false
    }
  }, [commit])

  return { votings, createVoting, deleteVoting, addProject, setName, setImage, vote }
}
