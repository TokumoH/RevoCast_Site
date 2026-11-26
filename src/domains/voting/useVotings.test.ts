// @vitest-environment jsdom
import { createHash, webcrypto } from "node:crypto"
import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { votingLimits } from "./data"

// Mesmo cálculo de scripts/vote-code.mjs (hashCode). Se o site e o gerador divergirem, estes testes quebram.
const hashLikeGenerator = (code: string) => createHash("sha256").update(code.trim().toUpperCase()).digest("hex")

const STORAGE_KEY = "revocast:voting:sessions:v2"
const LEGACY_KEY = "revocast:voting:state:v1"
const VALID = ["RV-ABCD-2345", "RV-WXYZ-6789", "RV-HJKM-NPQR"]

function stubHashes(codes = VALID, init: { ok?: boolean; body?: unknown } = {}) {
  const fetchMock = vi.fn(async () => ({
    ok: init.ok ?? true,
    json: async () => init.body ?? codes.map(hashLikeGenerator),
  }))
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

// O módulo guarda em memória a lista de hashes; cada teste carrega uma cópia nova.
async function setup() {
  vi.resetModules()
  const { useVotings } = await import("./useVotings")
  return renderHook(() => useVotings())
}

async function createWithProjects(result: { current: ReturnType<typeof import("./useVotings").useVotings> }, title: string, projects: number) {
  let id = ""
  act(() => { id = result.current.createVoting(title) })
  for (let i = 0; i < projects; i++) act(() => result.current.addProject(id))
  return id
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("crypto", webcrypto)
})

describe("useVotings: votação e projetos", () => {
  it("cria votação com título aparado e limitado a 80 caracteres e persiste no navegador", async () => {
    stubHashes()
    const { result } = await setup()
    act(() => { result.current.createVoting(`  ${"x".repeat(100)}  `) })
    expect(result.current.votings).toHaveLength(1)
    expect(result.current.votings[0].title).toBe("x".repeat(80))
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).votings).toHaveLength(1)
  })

  it("recusa título vazio", async () => {
    stubHashes()
    const { result } = await setup()
    expect(() => result.current.createVoting("   ")).toThrow("Informe um nome")
  })

  it(`limita a ${votingLimits.maxProjects} projetos por votação`, async () => {
    stubHashes()
    const { result } = await setup()
    const id = await createWithProjects(result, "Feira", votingLimits.maxProjects + 3)
    const projects = result.current.votings.find((v) => v.id === id)!.projects
    expect(projects).toHaveLength(votingLimits.maxProjects)
    expect(new Set(projects.map((p) => p.id)).size).toBe(votingLimits.maxProjects)
  })
})

describe("useVotings: voto com código", () => {
  it("aceita código do lote gerado (paridade com scripts/vote-code.mjs) e soma 1 voto", async () => {
    stubHashes()
    const { result } = await setup()
    const id = await createWithProjects(result, "Feira", 2)
    await act(() => result.current.vote(id, 1, " rv-abcd-2345 "))
    const [first, second] = result.current.votings[0].projects
    expect([first.votes, second.votes]).toEqual([1, 0])
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).usedCodes).toEqual([hashLikeGenerator("RV-ABCD-2345")])
  })

  it("não guarda o código em texto puro no navegador, só o hash", async () => {
    stubHashes()
    const { result } = await setup()
    const id = await createWithProjects(result, "Feira", 1)
    await act(() => result.current.vote(id, 1, "RV-ABCD-2345"))
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain("RV-ABCD-2345")
  })

  it("recusa reuso do mesmo código, inclusive em outra votação", async () => {
    stubHashes()
    const { result } = await setup()
    const a = await createWithProjects(result, "Manhã", 1)
    const b = await createWithProjects(result, "Tarde", 1)
    await act(() => result.current.vote(a, 1, "RV-ABCD-2345"))
    await expect(result.current.vote(a, 1, "RV-ABCD-2345")).rejects.toThrow("já foi utilizado")
    await expect(result.current.vote(b, 1, "rv-abcd-2345")).rejects.toThrow("já foi utilizado")
    expect(result.current.votings.find((v) => v.id === b)!.projects[0].votes).toBe(0)
  })

  it("excluir a votação não libera os códigos já usados", async () => {
    stubHashes()
    const { result } = await setup()
    const a = await createWithProjects(result, "Manhã", 1)
    await act(() => result.current.vote(a, 1, "RV-ABCD-2345"))
    act(() => result.current.deleteVoting(a))
    const b = await createWithProjects(result, "Tarde", 1)
    await expect(result.current.vote(b, 1, "RV-ABCD-2345")).rejects.toThrow("já foi utilizado")
  })

  it.each([
    ["formato inválido", "ABCD-2345", "Confira o código"],
    ["letra ambígua (O)", "RV-ABCO-2345", "Confira o código"],
    ["fora do lote", "RV-ZZZZ-2222", "Código inválido"],
  ])("recusa %s sem contar voto", async (_case, code, message) => {
    stubHashes()
    const { result } = await setup()
    const id = await createWithProjects(result, "Feira", 1)
    await expect(result.current.vote(id, 1, code)).rejects.toThrow(message)
    expect(result.current.votings[0].projects[0].votes).toBe(0)
  })

  it("recusa votação ou projeto inexistente", async () => {
    stubHashes()
    const { result } = await setup()
    const id = await createWithProjects(result, "Feira", 1)
    await expect(result.current.vote("nao-existe", 1, "RV-ABCD-2345")).rejects.toThrow("Votação não encontrada")
    await expect(result.current.vote(id, 99, "RV-WXYZ-6789")).rejects.toThrow("Projeto não encontrado")
  })

  it("avisa quando o lote não foi publicado e tenta de novo na próxima vez", async () => {
    const fetchMock = stubHashes(VALID, { ok: false })
    const { result } = await setup()
    const id = await createWithProjects(result, "Feira", 1)
    await expect(result.current.vote(id, 1, "RV-ABCD-2345")).rejects.toThrow("ainda não foram configurados")
    fetchMock.mockResolvedValue({ ok: true, json: async () => VALID.map(hashLikeGenerator) })
    await act(() => result.current.vote(id, 1, "RV-ABCD-2345"))
    expect(result.current.votings[0].projects[0].votes).toBe(1)
  })

  it("recusa lista de hashes malformada", async () => {
    stubHashes(VALID, { body: { not: "a list" } })
    const { result } = await setup()
    const id = await createWithProjects(result, "Feira", 1)
    await expect(result.current.vote(id, 1, "RV-ABCD-2345")).rejects.toThrow("lista de códigos está inválida")
  })
})

describe("useVotings: dado corrompido não apaga a apuração", () => {
  const used = () => hashLikeGenerator("RV-WXYZ-6789")
  const validVoting = { id: "boa", title: "Feira", createdAt: 1, projects: [{ id: 1, name: "A", image: "", votes: 4 }] }
  const brokenVoting = { id: "ruim", title: "Outra", createdAt: 2, projects: [{ id: 1, name: "B", image: "", votes: 2 }, { id: 2, name: "C", image: "", votes: -1 }] }

  it("um projeto inválido não descarta as outras votações nem os códigos usados", async () => {
    stubHashes()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ votings: [validVoting, brokenVoting], usedCodes: [used()] }))
    const { result } = await setup()
    expect(result.current.votings.map((v) => v.id)).toEqual(["boa", "ruim"])
    expect(result.current.votings[1].projects).toEqual([{ id: 1, name: "B", image: "", votes: 2 }])
    await expect(result.current.vote("boa", 1, "RV-WXYZ-6789")).rejects.toThrow("já foi utilizado")
  })

  it("depois da próxima gravação, os dados válidos e os códigos usados continuam salvos", async () => {
    stubHashes()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ votings: [validVoting, brokenVoting], usedCodes: [used()] }))
    const { result } = await setup()
    act(() => { result.current.createVoting("Nova") })
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(saved.votings.map((v: { id: string }) => v.id)).toEqual(["boa", "ruim", expect.any(String)])
    expect(saved.usedCodes).toEqual([used()])
  })

  it("guarda uma cópia do dado original antes de descartar qualquer parte", async () => {
    stubHashes()
    const raw = JSON.stringify({ votings: [validVoting, brokenVoting], usedCodes: [used()] })
    localStorage.setItem(STORAGE_KEY, raw)
    await setup()
    const backups = Object.keys(localStorage).filter((k) => k.startsWith(`${STORAGE_KEY}:backup:`))
    expect(backups).toHaveLength(1)
    expect(localStorage.getItem(backups[0])).toBe(raw)
  })

  it("JSON quebrado: guarda cópia e recupera os códigos usados (hashes) do texto", async () => {
    stubHashes()
    const raw = `{"votings":[{"id":"x"`  + `], "usedCodes":["${used()}"`
    localStorage.setItem(STORAGE_KEY, raw)
    const { result } = await setup()
    expect(result.current.votings).toEqual([])
    const backups = Object.keys(localStorage).filter((k) => k.startsWith(`${STORAGE_KEY}:backup:`))
    expect(backups.map((k) => localStorage.getItem(k))).toEqual([raw])
    const id = await createWithProjects(result, "Nova", 1)
    await expect(result.current.vote(id, 1, "RV-WXYZ-6789")).rejects.toThrow("já foi utilizado")
  })

  it("recarregar a página não cria uma cópia nova a cada vez (a versão limpa é gravada na primeira leitura)", async () => {
    stubHashes()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ votings: [validVoting, brokenVoting], usedCodes: [used()] }))
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ["Date"] })
    try {
      vi.setSystemTime(new Date("2026-11-26T10:00:00Z"))
      await setup()
      vi.setSystemTime(new Date("2026-11-26T10:05:00Z")) // horários diferentes: chaves de cópia diferentes
      await setup()
    } finally {
      vi.useRealTimers()
    }
    expect(Object.keys(localStorage).filter((k) => k.startsWith(`${STORAGE_KEY}:backup:`))).toHaveLength(1)
  })

  it("sem espaço para a cópia: não sobrescreve o original ao abrir a página", async () => {
    stubHashes()
    const raw = JSON.stringify({ votings: [validVoting, brokenVoting], usedCodes: [used()] })
    localStorage.setItem(STORAGE_KEY, raw)
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key.includes(":backup:")) throw new DOMException("cheio", "QuotaExceededError")
      return setItem.call(this, key, value)
    })
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const { result } = await setup()
    expect(localStorage.getItem(STORAGE_KEY)).toBe(raw)
    expect(result.current.votings.map((v) => v.id)).toEqual(["boa", "ruim"])
  })

  it("dado válido não gera cópia de segurança", async () => {
    stubHashes()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ votings: [validVoting], usedCodes: [] }))
    await setup()
    expect(Object.keys(localStorage).filter((k) => k.includes(":backup:"))).toEqual([])
  })
})

describe("useVotings: dados salvos", () => {
  it("migra a votação única de versões antigas sem perder votos nem códigos usados", async () => {
    stubHashes()
    const used = hashLikeGenerator("RV-ABCD-2345")
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ projects: [{ id: 1, name: "Robô", image: "", votes: 3 }], usedCodes: [used] }))
    const { result } = await setup()
    expect(result.current.votings).toHaveLength(1)
    expect(result.current.votings[0]).toMatchObject({ title: "Votação anterior", projects: [{ name: "Robô", votes: 3 }] })
    await expect(result.current.vote(result.current.votings[0].id, 1, "RV-ABCD-2345")).rejects.toThrow("já foi utilizado")
  })

  it("ignora dados corrompidos e começa vazio", async () => {
    stubHashes()
    localStorage.setItem(STORAGE_KEY, "{isto não é json")
    const { result } = await setup()
    expect(result.current.votings).toEqual([])
  })

  it("recarrega votações e códigos usados salvos (sobrevive a atualizar a página)", async () => {
    stubHashes()
    const used = hashLikeGenerator("RV-WXYZ-6789")
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      votings: [{ id: "v1", title: "Feira", createdAt: 1, projects: [{ id: 1, name: "A", image: "", votes: 4 }] }],
      usedCodes: [used, 42],
    }))
    const { result } = await setup()
    expect(result.current.votings[0]).toMatchObject({ id: "v1", projects: [{ votes: 4 }] })
    await expect(result.current.vote("v1", 1, "RV-WXYZ-6789")).rejects.toThrow("já foi utilizado")
  })
})
