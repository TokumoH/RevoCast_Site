import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { loadEnv } from "vite"
import { describe, expect, it } from "vitest"
import { members } from "./data"
import { parseMembersText } from "./members-source"

const BASE = import.meta.env.BASE_URL
const PUBLIC = resolve(__dirname, "../../../public")

describe("members (equipe vinda do build)", () => {
  // Os testes rodam com o mesmo plugin do build; sem TEAM_MEMBERS no ambiente, a origem é o members.json.
  const fromFile = parseMembersText(readFileSync(resolve(__dirname, "members.json"), "utf8"), "file").members

  // O plugin lê TEAM_MEMBERS do process.env e dos .env* (inclusive .env.local no modo test); com ela preenchida,
  // a origem não é o arquivo e este teste não se aplica.
  const envOverride = Boolean(loadEnv("test", resolve(__dirname, "../../.."), "TEAM_").TEAM_MEMBERS)
  it.skipIf(envOverride)("são os integrantes do members.json, na mesma ordem", () => {
    expect(members.map((m) => m.name)).toEqual(fromFile.map((m) => m.name))
  })

  it("foto local vira caminho em public/images/team/; link e vazio passam como estão", () => {
    for (const m of members) {
      if (!m.photo) continue
      expect(m.photo.startsWith(`${BASE}images/team/`) || m.photo.startsWith("https://")).toBe(true)
    }
  })

  it("toda foto local do members.json existe em public/images/team/ (sem foto quebrada por padrão)", () => {
    const missing = fromFile.filter((m) => m.photo && !m.photo.startsWith("https://") && !existsSync(resolve(PUBLIC, "images/team", m.photo)))
    expect(missing.map((m) => m.photo)).toEqual([])
  })
})
