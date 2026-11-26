import { describe, expect, it } from "vitest"
import { backupContent, mergeCodes, parseVotingStore, serializeStore } from "./votingStore"

const id = () => "id-fixo"
const NOW = 1_700_000_000_000
const hash = (c: string) => c.repeat(64)
const project = (pid: number, votes: unknown = 1) => ({ id: pid, name: `P${pid}`, image: "", votes })
const voting = (vid: string, projects: unknown[]) => ({ id: vid, title: vid, createdAt: 1, projects })
const text = (value: unknown) => (typeof value === "string" || value === null ? (value as string | null) : JSON.stringify(value))
const parse = (current: unknown, legacy: unknown = null) => parseVotingStore(text(current), text(legacy), id, NOW)

describe("parseVotingStore: formato atual", () => {
  it("dado válido passa inteiro, sem migração nem cópia", () => {
    const data = { votings: [voting("a", [project(1, 3)])], usedCodes: [hash("a")] }
    expect(parse(data)).toEqual({ store: data, migrated: false, needsBackup: false, corrupt: false, discarded: { votings: [], projects: [] } })
  })

  it.each([
    ["votos negativos", -1],
    ["votos NaN (vira null no JSON)", Number.NaN],
    ["votos em texto", "3"],
  ])("projeto com %s sai sozinho; o resto da votação fica", (_case, votes) => {
    const r = parse({ votings: [voting("a", [project(1, 5), project(2, votes)]), voting("b", [project(1, 2)])], usedCodes: [hash("a")] })
    expect(r.store.votings).toEqual([voting("a", [project(1, 5)]), voting("b", [project(1, 2)])])
    expect(r.store.usedCodes).toEqual([hash("a")])
    expect(r).toMatchObject({ migrated: false, needsBackup: true, corrupt: false })
    expect(r.discarded.projects).toEqual([{ votingId: "a", project: JSON.parse(JSON.stringify(project(2, votes))) }])
  })

  it("votação sem id/título/data sai sozinha (guardada em 'discarded'); códigos ficam", () => {
    const bad = { title: "sem id", createdAt: 1, projects: [] }
    const r = parse({ votings: [bad, voting("b", [])], usedCodes: [hash("b")] })
    expect(r.store.votings.map((v) => v.id)).toEqual(["b"])
    expect(r.store.usedCodes).toEqual([hash("b")])
    expect(r.discarded.votings).toEqual([bad])
  })

  it.each([
    ["ausente", { votings: [voting("a", [])] }],
    ["em texto", { votings: [voting("a", [])], usedCodes: hash("c") }],
    ["como objeto", { votings: [voting("a", [])], usedCodes: { 0: hash("c") } }],
  ])("usedCodes %s: fora do formato; os hashes do texto são recuperados e há cópia", (_case, data) => {
    const r = parse(data)
    expect(r.store.votings.map((v) => v.id)).toEqual(["a"])
    expect(r.store.usedCodes).toEqual("usedCodes" in data ? [hash("c")] : [])
    expect(r).toMatchObject({ corrupt: true, needsBackup: true, migrated: true })
  })

  it("votações fora de lista: códigos ficam e o texto é recuperado", () => {
    const r = parse({ votings: "quebrado", usedCodes: [hash("a"), 7, hash("a"), null, hash("b")] })
    expect(r.store).toEqual({ votings: [], usedCodes: [hash("a"), hash("b")] })
    expect(r.corrupt).toBe(true)
  })

  it("objeto na chave atual nunca cai na migração antiga da chave v1 (que apagaria tudo)", () => {
    const r = parse({ votings: [voting("a", [project(1, -1)])], usedCodes: [] }, { projects: [project(9)], usedCodes: [] })
    expect(r.store.votings.map((v) => v.id)).toEqual(["a"])
  })

  it("formato da primeira versão gravado na chave atual vira 'Votação anterior' (com cópia)", () => {
    const r = parse({ projects: [project(1, 3), project(2, -1)], usedCodes: [hash("e")] })
    expect(r.store).toEqual({ votings: [{ id: "id-fixo", title: "Votação anterior", createdAt: NOW, projects: [project(1, 3)] }], usedCodes: [hash("e")] })
    expect(r).toMatchObject({ corrupt: true, needsBackup: true, migrated: true })
  })
})

describe("parseVotingStore: texto corrompido", () => {
  it("JSON ilegível: sem votações, mas recupera os hashes de códigos usados", () => {
    const raw = `{"usedCodes":["${hash("a")}","${hash("b")}","${hash("a")}"],"votings":[{"id":"x","projects":[{"image":"data:image/webp;base64,AbC123"`
    const r = parse(raw)
    expect(r.store).toEqual({ votings: [], usedCodes: [hash("a"), hash("b")] })
    expect(r).toMatchObject({ migrated: true, needsBackup: true, corrupt: true })
  })

  it("não confunde hexadecimal curto, maiúsculo ou colado em outro texto com hash", () => {
    expect(parse(`{"x":"${"a".repeat(63)}","y":"${"A".repeat(64)}","z":"g${"b".repeat(64)}"`).store.usedCodes).toEqual([])
  })

  it("store gravado como texto duas vezes (JSON que é uma string): hashes recuperados", () => {
    const double = JSON.stringify(JSON.stringify({ votings: [], usedCodes: [hash("d")] }))
    expect(parse(double)).toMatchObject({ store: { votings: [], usedCodes: [hash("d")] }, corrupt: true, needsBackup: true })
  })

  it.each(["42", "null"])("JSON que não é objeto (%s) é tratado como corrompido", (raw) => {
    expect(parse(raw)).toMatchObject({ store: { votings: [], usedCodes: [] }, needsBackup: true, corrupt: true })
  })
})

describe("parseVotingStore: migrações", () => {
  it("formato intermediário (lista): junta os códigos de TODAS as entradas, inclusive de votação descartada", () => {
    const r = parse([
      { ...voting("a", [project(1, 2), project(2, -1)]), usedCodes: [hash("a")] },
      { title: "sem id", projects: [], usedCodes: [hash("f")] },
      { ...voting("b", []), usedCodes: [hash("a"), hash("b")] },
    ])
    expect(r.store).toEqual({ votings: [voting("a", [project(1, 2)]), voting("b", [])], usedCodes: [hash("a"), hash("f"), hash("b")] })
    expect(r).toMatchObject({ migrated: true, needsBackup: true })
  })

  it("primeira versão (chave antiga) vira 'Votação anterior' com votos e códigos, sem cópia", () => {
    const r = parse(null, { projects: [project(1, 3), project(2, -1)], usedCodes: [hash("c")] })
    expect(r.store).toEqual({ votings: [{ id: "id-fixo", title: "Votação anterior", createdAt: NOW, projects: [project(1, 3)] }], usedCodes: [hash("c")] })
    expect(r).toMatchObject({ migrated: true, needsBackup: false })
  })

  it("chave antiga vazia ou ausente: começa vazio, sem gravar nada", () => {
    expect(parse(null, null)).toMatchObject({ store: { votings: [], usedCodes: [] }, migrated: false, needsBackup: false })
    expect(parse(null, { projects: [], usedCodes: [] })).toMatchObject({ migrated: false })
  })

  it("chave antiga com JSON ilegível: recupera os hashes e grava na chave nova (a antiga nunca é sobrescrita)", () => {
    expect(parse(null, `{"usedCodes":["${hash("d")}"`)).toMatchObject({ store: { usedCodes: [hash("d")] }, migrated: true, needsBackup: false })
  })
})

describe("cópia de segurança e gravação", () => {
  it("dado legível: a cópia leva só o descartado e os códigos (pequena, sem as imagens)", () => {
    const raw = JSON.stringify({ votings: [voting("a", [{ ...project(1, 2), image: "x".repeat(10_000) }, project(2, -1)])], usedCodes: [hash("a")] })
    const read = parseVotingStore(raw, null, id, NOW)
    const backup = JSON.parse(backupContent(raw, read, NOW))
    expect(backup).toEqual({ savedAt: new Date(NOW).toISOString(), usedCodes: [hash("a")], discarded: { votings: [], projects: [{ votingId: "a", project: project(2, -1) }] } })
    expect(backupContent(raw, read, NOW).length).toBeLessThan(1_000)
  })

  it("texto ilegível ou fora do formato: a cópia é o texto inteiro", () => {
    const raw = `{"votings":[`
    expect(backupContent(raw, parseVotingStore(raw, null, id, NOW), NOW)).toBe(raw)
  })

  it("grava usedCodes antes das votações (uma gravação interrompida perde os códigos por último)", () => {
    expect(serializeStore({ votings: [], usedCodes: [hash("a")] }).indexOf("usedCodes")).toBeLessThan(serializeStore({ votings: [], usedCodes: [] }).indexOf("votings"))
    expect(Object.keys(JSON.parse(serializeStore({ votings: [], usedCodes: [] })))).toEqual(["usedCodes", "votings"])
  })

  it("junta códigos de duas abas sem repetir", () => {
    expect(mergeCodes([hash("a"), hash("b")], [hash("b"), hash("c")])).toEqual([hash("a"), hash("b"), hash("c")])
  })
})
