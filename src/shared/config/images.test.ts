import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { images, teamPhoto } from "./images"

const BASE = import.meta.env.BASE_URL
const publicPath = (url: string) => resolve(__dirname, "../../../public", url.slice(BASE.length))

describe("images", () => {
  it("monta caminhos relativos a partir de public/images/", () => {
    expect(images.brand.logo).toBe(`${BASE}images/brand/logo.png`)
    expect(teamPhoto("ana.jpg")).toBe(`${BASE}images/team/ana.jpg`)
  })

  it("foto vazia vira espaço reservado (string vazia)", () => {
    expect(teamPhoto("")).toBe("")
  })

  it("todas as imagens locais configuradas existem em public/ (sem imagem quebrada no site)", () => {
    const urls = [images.brand.logo, ...Object.values(images.episodes), images.about.team, images.team.group]
    const missing = urls.filter((url) => url && url.startsWith(BASE) && !existsSync(publicPath(url)))
    expect(missing).toEqual([])
  })
})
