import { describe, expect, it } from "vitest"
import { parseVotingStore } from "./votingStore"

const id = () => "id-fixo"
const NOW = 1_700_000_000_000
const hash = (c: string) => c.repeat(64)
const project = (pid: number, votes: unknown = 1) => ({ id: pid, name: `P${pid}`, image: "", votes })
const voting = (vid: string, projects: unknown[]) => ({ id: vid, title: vid, createdAt: 1, projects })
const parse = (current: unknown, legacy: unknown = null) =>
  parseVotingStore(typeof current === "string" || current === null ? (current as string | null) : JSON.stringify(current),
    typeof legacy === "string" || legacy === null ? (legacy as string | null) : JSON.stringify(legacy), id, NOW)

describe("parseVotingStore: formato atual", () => {
  it("dado válido passa inteiro, sem migração nem cópia", () => {
    const data = { votings: [voting("a", [project(1, 3)])], usedCodes: [hash("a")] }
    expect(parse(data)).toEqual({ store: data, migrated: false, needsBackup: false, dropped: { votings: 0, projects: 0, corrupt: false } })
  })

  it.each([
    ["votos negativos", -1],
    ["votos NaN (vira null no JSON)", Number.NaN],
    ["votos em texto", "3"],
  ])("projeto com %s sai sozinho; o resto da votação fica", (_case, votes) => {
    const r = parse({ votings: [voting("a", [project(1, 5), project(2, votes)]), voting("b", [project(1, 2)])], usedCodes: [hash("a")] })
    expect(r.store.votings).toEqual([voting("a", [project(1, 5)]), voting("b", [project(1, 2)])])
    expect(r.store.usedCodes).toEqual([hash("a")])
    expect(r).toMatchObject({ migrated: false, needsBackup: true, dropped: { votings: 0, projects: 1 } })
  })

  it("votação sem id/título/data sai sozinha; códigos ficam", () => {
    const r = parse({ votings: [{ title: "sem id", createdAt: 1, projects: [] }, voting("b", [])], usedCodes: [hash("b")] })
    expect(r.store.votings.map((v) => v.id)).toEqual(["b"])
    expect(r.store.usedCodes).toEqual([hash("b")])
    expect(r.dropped).toEqual({ votings: 1, projects: 0, corrupt: false })
  })

  it("códigos usados: tira o que não é texto e repetidos, mesmo sem votações válidas", () => {
    const r = parse({ votings: "quebrado", usedCodes: [hash("a"), 7, hash("a"), null, hash("b")] })
    expect(r.store).toEqual({ votings: [], usedCodes: [hash("a"), hash("b")] })
    expect(r.needsBackup).toBe(true)
  })

  it("objeto na chave atual nunca cai na migração antiga (que apagaria tudo)", () => {
    const r = parse({ votings: [voting("a", [project(1, -1)])], usedCodes: [] }, { projects: [project(9)], usedCodes: [] })
    expect(r.store.votings.map((v) => v.id)).toEqual(["a"])
  })
})

describe("parseVotingStore: texto corrompido", () => {
  it("JSON quebrado: sem votações, mas recupera os hashes de códigos usados", () => {
    const raw = `{"votings":[{"id":"x","projects":[{"image":"data:image/webp;base64,AbC123"}],"usedCodes":["${hash("a")}","${hash("b")}","${hash("a")}"`
    const r = parse(raw)
    expect(r.store).toEqual({ votings: [], usedCodes: [hash("a"), hash("b")] })
    expect(r).toMatchObject({ migrated: true, needsBackup: true, dropped: { corrupt: true } })
  })

  it("não confunde texto hexadecimal curto ou maiúsculo com hash", () => {
    expect(parse(`{"x":"${"a".repeat(63)}","y":"${"A".repeat(64)}"`).store.usedCodes).toEqual([])
  })

  it.each(["42", "null", '"texto"'])("JSON que não é objeto (%s) é tratado como corrompido", (raw) => {
    expect(parse(raw)).toMatchObject({ store: { votings: [], usedCodes: [] }, needsBackup: true })
  })
})

describe("parseVotingStore: migrações", () => {
  it("formato intermediário (lista): junta os códigos de cada votação e mantém projetos válidos", () => {
    const r = parse([
      { ...voting("a", [project(1, 2), project(2, -1)]), usedCodes: [hash("a")] },
      { ...voting("b", []), usedCodes: [hash("a"), hash("b")] },
    ])
    expect(r.store).toEqual({ votings: [voting("a", [project(1, 2)]), voting("b", [])], usedCodes: [hash("a"), hash("b")] })
    expect(r).toMatchObject({ migrated: true, needsBackup: true, dropped: { projects: 1 } })
  })

  it("primeira versão (chave antiga) vira 'Votação anterior' com votos e códigos", () => {
    const r = parse(null, { projects: [project(1, 3), project(2, -1)], usedCodes: [hash("c")] })
    expect(r.store).toEqual({ votings: [{ id: "id-fixo", title: "Votação anterior", createdAt: NOW, projects: [project(1, 3)] }], usedCodes: [hash("c")] })
    expect(r).toMatchObject({ migrated: true, needsBackup: false })
  })

  it("chave antiga vazia ou ausente: começa vazio, sem gravar nada", () => {
    expect(parse(null, null)).toMatchObject({ store: { votings: [], usedCodes: [] }, migrated: false, needsBackup: false })
    expect(parse(null, { projects: [], usedCodes: [] })).toMatchObject({ migrated: false })
  })

  it("chave antiga com JSON quebrado: recupera os hashes (a chave antiga nunca é sobrescrita)", () => {
    expect(parse(null, `{"usedCodes":["${hash("d")}"`).store.usedCodes).toEqual([hash("d")])
  })
})
