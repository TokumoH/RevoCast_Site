import { useCallback, useRef, useState } from "react"
import type { Project, Voting } from "./model"
import { votingLimits } from "./data"
import { BACKUP_PREFIX, LEGACY_STORAGE_KEY, parseVotingStore, STORAGE_KEY, type VotingStore } from "./votingStore"

let validHashesPromise: Promise<Set<string>> | null = null

/**
 * Lê o que está salvo. Se algo for descartado (item inválido ou texto corrompido), guarda antes uma cópia do texto
 * original em `${BACKUP_PREFIX}<data>`, para a organização poder recuperar à mão; depois grava o resultado limpo.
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
  const { store, migrated, needsBackup, dropped } = parseVotingStore(current, legacy, makeId, Date.now())
  if (needsBackup && current) {
    try {
      localStorage.setItem(`${BACKUP_PREFIX}${new Date().toISOString()}`, current)
    } catch {
      // Sem espaço para a cópia: segue sem gravar por cima agora; o dado original só é substituído na próxima ação.
      console.warn("[votação] dados salvos com problemas e sem espaço para cópia de segurança; o original continua na chave atual até a próxima gravação.")
      return store
    }
    console.warn(`[votação] dados salvos com problemas: ${dropped.votings} votação(ões) e ${dropped.projects} projeto(s) inválidos descartados${dropped.corrupt ? " (texto corrompido; códigos usados recuperados)" : ""}. Cópia do original em ${BACKUP_PREFIX}…`)
  }
  if (migrated || needsBackup) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
    } catch {
      // Sem espaço: a próxima ação tenta de novo (persistStore avisa o usuário).
    }
  }
  return store
}

function persistStore(store: VotingStore) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    throw new Error("Não foi possível salvar os dados neste navegador. Libere espaço ou reduza o tamanho das imagens dos projetos.")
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
    // Persistir antes de atualizar a interface para não mostrar alterações que não foram salvas.
    persistStore(next)
    storeRef.current = next
    setStore(next)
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

      const currentStore = storeRef.current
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
