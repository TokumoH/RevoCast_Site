import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createServer } from "vite"
import { afterAll, describe, expect, it, vi } from "vitest"
import { ENV_NAME, missingPhotos, moduleCode, teamMembersPlugin, VIRTUAL_ID } from "./team-members"

// Projeto falso: members.json e public/images/team/ com uma foto.
const root = mkdtempSync(join(tmpdir(), "team-plugin-"))
mkdirSync(join(root, "src/domains/team"), { recursive: true })
mkdirSync(join(root, "public/images/team"), { recursive: true })
writeFileSync(join(root, "public/images/team/ana.jpg"), "")
writeFileSync(join(root, "src/domains/team/members.json"), JSON.stringify([{ name: "Ana", role: "Apresentação", photo: "ana.jpg" }]))
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** Executa resolveId + load como o Vite faria, com this.warn/addWatchFile simulados. */
function load(env: Record<string, string> = {}) {
  const plugin = teamMembersPlugin({ root, readEnv: () => env })
  const ctx = { warn: vi.fn(), addWatchFile: vi.fn() }
  const resolved = (plugin.resolveId as unknown as (id: string) => string | undefined)(VIRTUAL_ID)
  const code = (plugin.load as unknown as (this: typeof ctx, id: string) => string | undefined).call(ctx, resolved!)
  return { code, ctx, resolved }
}
const membersOf = (code: string | undefined) => JSON.parse(code!.replace(/^[\s\S]*export default /, "").trim())

describe("teamMembersPlugin", () => {
  it("resolve só o módulo virtual da equipe", () => {
    const plugin = teamMembersPlugin({ root })
    expect((plugin.resolveId as unknown as (id: string) => string | undefined)("react")).toBeUndefined()
    expect(load().resolved).toBe(`\0${VIRTUAL_ID}`)
  })

  it("sem variável, entrega o members.json e observa o arquivo (build --watch)", () => {
    const { code, ctx } = load()
    expect(membersOf(code)).toEqual([{ name: "Ana", role: "Apresentação", photo: "ana.jpg" }])
    expect(code).toContain("origem: src/domains/team/members.json")
    expect(ctx.addWatchFile).toHaveBeenCalledWith(resolve(root, "src/domains/team/members.json"))
    expect(ctx.warn).not.toHaveBeenCalled()
  })

  it(`com ${ENV_NAME}, a variável substitui o arquivo`, () => {
    const { code } = load({ [ENV_NAME]: "Bruno | Edição | https://exemplo.com/b.jpg\nCaio | Áudio" })
    expect(membersOf(code).map((m: { name: string }) => m.name)).toEqual(["Bruno", "Caio"])
    expect(code).toContain(`origem: ${ENV_NAME}`)
  })

  it("lista inválida derruba o build com todos os problemas", () => {
    expect(() => load({ [ENV_NAME]: "Sem Função\n | x | ../a.jpg" })).toThrow(
      /Equipe inválida \(variável TEAM_MEMBERS\):\n {2}- linha 1: "role" \(função\) é obrigatório\n {2}- linha 2/,
    )
  })

  it("foto local inexistente gera aviso, mas não derruba o build", () => {
    const { code, ctx } = load({ [ENV_NAME]: "Dani | Câmera | dani.jpg" })
    expect(membersOf(code)).toHaveLength(1)
    expect(ctx.warn).toHaveBeenCalledWith(expect.stringContaining("Dani: dani.jpg"))
  })

  it("foto com maiúsculas diferentes do arquivo avisa que não carrega na Vercel", () => {
    const { ctx } = load({ [ENV_NAME]: "Ana | x | ANA.jpg" })
    expect(ctx.warn).toHaveBeenCalledWith(expect.stringContaining('existe "ana.jpg"'))
  })

  it("link https:// não é conferido no disco", () => {
    expect(missingPhotos({ source: "env", errors: [], members: [{ name: "E", role: "x", photo: "https://x.com/e.jpg" }] }, root)).toEqual([])
  })

  it("o módulo gerado é JSON puro (texto da equipe não vira código)", () => {
    const code = moduleCode({ source: "env", errors: [], members: [{ name: '"; alert(1); "', role: "</script>", photo: "" }] })
    expect(membersOf(code)).toEqual([{ name: '"; alert(1); "', role: "</script>", photo: "" }])
  })
})

describe("servidor de dev real (npm run dev)", () => {
  it("editar o members.json troca a lista sem reiniciar o servidor", async () => {
    const server = await createServer({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [teamMembersPlugin({ root, readEnv: () => ({}) })],
      server: { port: 0, ws: false },
    })
    try {
      const env = server.environments.client
      const read = async () => (await env.transformRequest(VIRTUAL_ID))?.code ?? ""
      expect(await read()).toContain("Ana")
      writeFileSync(join(root, "src/domains/team/members.json"), JSON.stringify([{ name: "Zoe", role: "Câmera", photo: "" }]))
      let code = ""
      for (let i = 0; i < 40 && !code.includes("Zoe"); i++) {
        await new Promise((r) => setTimeout(r, 100))
        code = await read()
      }
      expect(code).toContain("Zoe")
      expect(code).not.toContain("Ana")
    } finally {
      writeFileSync(join(root, "src/domains/team/members.json"), JSON.stringify([{ name: "Ana", role: "Apresentação", photo: "ana.jpg" }]))
      await server.close()
    }
  }, 15000)
})
