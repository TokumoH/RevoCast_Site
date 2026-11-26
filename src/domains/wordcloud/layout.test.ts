// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"
import { computeLayout, resetMeasure, type Layout, type Size } from "./layout"
import type { CloudWord } from "./model"
import { wordSize } from "./words"

// O jsdom não tem canvas: getContext devolve null e o layout usa a largura estimada (55px por letra a 100px).
const GAP = 12
const box = (word: CloudWord, scale: number) => {
  const px = wordSize(word.count) * scale
  return { w: (word.text.length * 55 * px) / 100 + GAP, h: px * 1.1 + GAP }
}
const rect = (layout: Layout, word: CloudWord) => {
  const p = layout.pos[word.key]
  const b = box(word, layout.scale)
  return { l: p.x - b.w / 2, r: p.x + b.w / 2, t: p.y - b.h / 2, b: p.y + b.h / 2 }
}
const words = (...items: Array<[string, number]>): CloudWord[] => items.map(([text, count]) => ({ key: text, text, count }))

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
  resetMeasure()
})

describe("computeLayout", () => {
  const size: Size = { w: 1000, h: 460 }

  it("põe a primeira palavra no centro da área útil", () => {
    const cloud = words(["revocast", 1])
    const layout = computeLayout(cloud, null, size)
    expect(layout.pos.revocast.x).toBeCloseTo(size.w / 2, 0)
    expect(layout.pos.revocast.y).toBeCloseTo((44 + size.h - 14) / 2, 0)
  })

  it("não sobrepõe palavras e mantém todas dentro da área", () => {
    const cloud = words(["podcast", 4], ["atletica", 2], ["ifsp", 3], ["birigui", 1], ["feira", 1], ["ciencia", 2], ["musica", 1])
    const layout = computeLayout(cloud, null, size)
    const rects = cloud.map((w) => rect(layout, w))
    for (let i = 0; i < rects.length; i++) {
      const a = rects[i]
      expect(a.l).toBeGreaterThanOrEqual(16 - 0.5)
      expect(a.r).toBeLessThanOrEqual(size.w - 16 + 0.5)
      expect(a.t).toBeGreaterThanOrEqual(44 - 0.5)
      expect(a.b).toBeLessThanOrEqual(size.h - 14 + 0.5)
      for (let j = i + 1; j < rects.length; j++) {
        const b = rects[j]
        const overlap = a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t
        expect(overlap, `${cloud[i].key} x ${cloud[j].key}`).toBe(false)
      }
    }
  })

  it("é determinístico para a mesma entrada", () => {
    const cloud = words(["a", 1], ["bb", 2], ["ccc", 1])
    expect(computeLayout(cloud, null, size)).toEqual(computeLayout(cloud, null, size))
  })

  it("diminui a escala quando as palavras não cabem", () => {
    const cloud = words(...Array.from({ length: 25 }, (_, i) => [`palavra${i}`, 8] as [string, number]))
    const roomy = computeLayout(words(["palavra0", 8]), null, size)
    const crowded = computeLayout(cloud, null, size)
    expect(crowded.scale).toBeLessThan(roomy.scale)
    expect(crowded.scale).toBeGreaterThan(0)
  })

  it("acompanha proporcionalmente uma mudança de tamanho da tela", () => {
    const cloud = words(["revocast", 1])
    const first = computeLayout(cloud, null, size)
    const resized = computeLayout(cloud, first, { w: 800, h: 460 })
    expect(Object.keys(resized.pos)).toEqual(["revocast"])
    expect(resized.size).toEqual({ w: 800, h: 460 })
  })
})
