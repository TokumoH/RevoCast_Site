import { describe, expect, it } from "vitest"
import { audit } from "./audit"
import type { Project } from "./model"

const project = (id: number, name: string, votes: number): Project => ({ id, name, image: "", votes })

describe("audit", () => {
  it("ordena do mais votado ao menos votado e calcula a proporção pelo topo", () => {
    const result = audit([project(1, "A", 2), project(2, "B", 8), project(3, "C", 4)])
    expect(result.rows.map((r) => [r.label, r.votes, r.ratio])).toEqual([["B", 8, 1], ["C", 4, 0.5], ["A", 2, 0.25]])
    expect(result.champions.map((r) => r.label)).toEqual(["B"])
    expect(result.totalVotes).toBe(14)
  })

  it("declara todos os empatados no topo como campeões, na ordem da página", () => {
    const result = audit([project(1, "A", 5), project(2, "B", 3), project(3, "C", 5)])
    expect(result.champions.map((r) => r.label)).toEqual(["A", "C"])
  })

  it("sem votos não há campeão e as proporções ficam em zero (sem divisão por zero)", () => {
    const result = audit([project(1, "A", 0), project(2, "B", 0)])
    expect(result.champions).toEqual([])
    expect(result.rows.every((r) => r.ratio === 0)).toBe(true)
    expect(result.totalVotes).toBe(0)
  })

  it("lista vazia não quebra", () => {
    expect(audit([])).toEqual({ rows: [], champions: [], totalVotes: 0 })
  })

  it("usa o rótulo padrão para projeto sem nome, pela posição na página", () => {
    const result = audit([project(7, "  ", 1), project(9, "Robô", 0)])
    expect(result.rows[0]).toMatchObject({ id: 7, label: "Projeto 1" })
  })
})
