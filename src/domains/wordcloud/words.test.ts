import { describe, expect, it } from "vitest"
import { cloudLimits, cloudSize } from "./data"
import { addWords, parseWords, removeWord, wordHash, wordSize } from "./words"

describe("parseWords", () => {
  it("separa por qualquer espaço e tira pontuação só das pontas", () => {
    expect(parseWords("  Café,  rock'n'roll!\n\t(feira) ")).toEqual(["Café", "rock'n'roll", "feira"])
  })

  it("descarta entradas só com pontuação ou vazias", () => {
    expect(parseWords("!!! ... --")).toEqual([])
    expect(parseWords("")).toEqual([])
  })

  it("corta palavras maiores que o limite configurado", () => {
    const [word] = parseWords("a".repeat(cloudLimits.wordMax + 10))
    expect(word).toHaveLength(cloudLimits.wordMax)
  })

  it("mantém números e letras acentuadas", () => {
    expect(parseWords("2026 ação")).toEqual(["2026", "ação"])
  })
})

describe("addWords", () => {
  it("conta como a mesma palavra variações de maiúscula e acento", () => {
    const cloud = addWords([], ["Café", "cafe", "CAFÉ"])
    expect(cloud).toEqual([{ key: "cafe", text: "Café", count: 3 }])
  })

  it("acrescenta palavra nova no fim e preserva a grafia da primeira vez", () => {
    const cloud = addWords(addWords([], ["Rock"]), ["samba", "rock"])
    expect(cloud.map((w) => [w.text, w.count])).toEqual([["Rock", 2], ["samba", 1]])
  })

  it("não altera a lista recebida (estado React imutável)", () => {
    const current = [{ key: "rock", text: "rock", count: 1 }]
    const snapshot = structuredClone(current)
    addWords(current, ["rock"])
    expect(current).toEqual(snapshot)
  })
})

describe("removeWord", () => {
  it("remove a palavra inteira, qualquer que seja a contagem", () => {
    const cloud = addWords([], ["a", "b", "b"])
    expect(removeWord(cloud, "b")).toEqual([{ key: "a", text: "a", count: 1 }])
  })

  it("ignora chave inexistente", () => {
    const cloud = addWords([], ["a"])
    expect(removeWord(cloud, "zzz")).toEqual(cloud)
  })
})

describe("wordSize", () => {
  it("começa no mínimo e cresce com log2 da contagem", () => {
    expect(wordSize(1)).toBe(cloudSize.min)
    expect(wordSize(2)).toBe(cloudSize.min + cloudSize.step)
    expect(wordSize(4)).toBe(cloudSize.min + 2 * cloudSize.step)
  })

  it("nunca passa do máximo", () => {
    expect(wordSize(10_000)).toBe(cloudSize.max)
  })
})

describe("wordHash", () => {
  it("é determinístico e cabe em 32 bits sem sinal", () => {
    expect(wordHash("revocast")).toBe(wordHash("revocast"))
    expect(wordHash("revocast")).not.toBe(wordHash("revoada"))
    const h = wordHash("x".repeat(500))
    expect(Number.isInteger(h) && h >= 0 && h <= 0xffffffff).toBe(true)
  })
})
