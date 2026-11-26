import { describe, expect, it, vi } from "vitest"
import { fallbackEpisodes } from "./fallback"

const apiEpisode = (youtubeId: string, extra: Record<string, unknown> = {}) => ({
  id: youtubeId,
  youtubeId,
  title: `Vídeo ${youtubeId}`,
  description: "",
  tag: "Corte",
  thumbnail: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
  ...extra,
})

function stubApi(body: unknown, ok = true) {
  const fetchMock = vi.fn(async () => ({ ok, json: async () => body }))
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

// O cliente guarda a requisição em memória; cada teste usa uma cópia nova do módulo.
async function load() {
  vi.resetModules()
  return import("./api")
}

describe("fetchYouTubeData", () => {
  it("consulta /api/episodes e devolve episódios e estatísticas válidos", async () => {
    const fetchMock = stubApi({ episodes: [apiEpisode("abc")], stats: { videoCount: 10, viewCount: 99, subscriberCount: null } })
    const { fetchYouTubeData } = await load()
    const data = await fetchYouTubeData()
    expect(fetchMock).toHaveBeenCalledWith("/api/episodes")
    expect(data.episodes).toHaveLength(1)
    expect(data.stats).toEqual({ videoCount: 10, viewCount: 99, subscriberCount: null })
  })

  it("descarta episódios com campos faltando ou de tipo errado", async () => {
    stubApi({ episodes: [apiEpisode("ok"), { id: "x" }, apiEpisode("num", { title: 7 }), null], stats: null })
    const { fetchYouTubeData } = await load()
    const data = await fetchYouTubeData()
    expect(data.episodes.map((e) => e.youtubeId)).toEqual(["ok"])
  })

  it("prefere a capa personalizada do fallback quando o vídeo é conhecido", async () => {
    const known = fallbackEpisodes.find((e) => e.thumbnail)!
    stubApi({ episodes: [apiEpisode(known.youtubeId)], stats: null })
    const { fetchYouTubeData } = await load()
    const data = await fetchYouTubeData()
    expect(data.episodes[0].thumbnail).toBe(known.thumbnail)
  })

  it("ignora estatísticas malformadas sem perder os episódios", async () => {
    stubApi({ episodes: [apiEpisode("abc")], stats: { videoCount: "10" } })
    const { fetchYouTubeData } = await load()
    expect((await fetchYouTubeData()).stats).toBeNull()
  })

  it.each([
    ["HTTP com erro", { episodes: [] }, false, "Não foi possível carregar"],
    ["resposta não é objeto", "texto", true, "Resposta inválida"],
    ["episodes não é lista", { episodes: {} }, true, "Resposta inválida"],
    ["nenhum episódio válido", { episodes: [{}] }, true, "não retornou episódios válidos"],
  ])("rejeita quando %s (a tela continua no fallback)", async (_case, body, ok, message) => {
    stubApi(body, ok as boolean)
    const { fetchYouTubeData } = await load()
    await expect(fetchYouTubeData()).rejects.toThrow(message as string)
  })

  it("reaproveita a mesma requisição e só tenta de novo depois de uma falha", async () => {
    const fetchMock = stubApi({ episodes: [] }, false)
    const { fetchYouTubeData } = await load()
    await expect(fetchYouTubeData()).rejects.toThrow()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ episodes: [apiEpisode("abc")], stats: null }) })
    const [a, b] = await Promise.all([fetchYouTubeData(), fetchYouTubeData()])
    expect(a).toBe(b)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
