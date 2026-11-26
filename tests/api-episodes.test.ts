// Testes da função serverless api/episodes.ts. Ficam fora de api/ porque a Vercel publica
// todo arquivo daquela pasta como endpoint (o rpc:grants-check também barraria um teste ali).
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { IncomingMessage, ServerResponse } from "node:http"
import handler from "../api/episodes"

const FAKE_KEY = "test-key-not-real"

type Captured = { status: number; headers: Record<string, string>; body: any }

function call(method = "GET") {
  const captured: Captured = { status: 0, headers: {}, body: undefined }
  const response = {
    set statusCode(value: number) { captured.status = value },
    setHeader(name: string, value: string) { captured.headers[name.toLowerCase()] = value },
    end(chunk: string) { captured.body = JSON.parse(chunk) },
  } as unknown as ServerResponse
  return handler({ method } as IncomingMessage, response).then(() => captured)
}

const json = (body: unknown, ok = true) => ({ ok, json: async () => body })
const playlistItem = (videoId: string, title = `Vídeo ${videoId}`) => ({
  contentDetails: { videoId },
  snippet: { title, description: "desc", thumbnails: { high: { url: `https://i.ytimg.com/vi/${videoId}/hq.jpg` } } },
})

/** Simula a YouTube Data API por endpoint. */
function stubYouTube(overrides: Partial<Record<"channels" | "playlistItems" | "videos", (url: URL) => unknown>> = {}) {
  const fetchMock = vi.fn(async (input: URL | string) => {
    const url = new URL(String(input))
    const kind = url.pathname.split("/").pop() as "channels" | "playlistItems" | "videos"
    if (overrides[kind]) return overrides[kind]!(url)
    if (kind === "channels") {
      return json({ items: [{ id: "UC1", contentDetails: { relatedPlaylists: { uploads: "UU1" } }, statistics: { videoCount: "3", viewCount: "1000", subscriberCount: "50" } }] })
    }
    if (kind === "playlistItems") {
      return url.searchParams.get("pageToken") === "p2"
        ? json({ items: [playlistItem("old")] })
        : json({ items: [playlistItem("new"), playlistItem("live1")], nextPageToken: "p2" })
    }
    return json({ items: [{ id: "live1", liveStreamingDetails: { actualStartTime: "2026-01-01" } }, { id: "new" }, { id: "old" }] })
  })
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

beforeEach(() => {
  vi.stubEnv("YOUTUBE_API_KEY", FAKE_KEY)
})

describe("api/episodes", () => {
  it("só aceita GET e informa o cabeçalho Allow", async () => {
    stubYouTube()
    const res = await call("POST")
    expect(res.status).toBe(405)
    expect(res.headers.allow).toBe("GET")
  })

  it("responde 503 sem a chave configurada, sem chamar o YouTube", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "")
    const fetchMock = stubYouTube()
    const res = await call()
    expect(res.status).toBe(503)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // A playlist de envios vem do mais novo ao mais antigo; a função inverte para o mesmo sentido do fallback
  // (ep01 → ep07), e EpisodesSection pega os 7 últimos.
  it("percorre todas as páginas, marca transmissões como Episódio e ordena do mais antigo ao mais recente", async () => {
    const fetchMock = stubYouTube()
    const res = await call()
    expect(res.status).toBe(200)
    expect(res.body.episodes.map((e: any) => [e.youtubeId, e.tag])).toEqual([["old", "Corte"], ["live1", "Episódio"], ["new", "Corte"]])
    expect(res.body.stats).toEqual({ videoCount: 3, viewCount: 1000, subscriberCount: 50 })
    expect(res.headers["cache-control"]).toContain("s-maxage=3600")
    const hosts = new Set(fetchMock.mock.calls.map(([u]) => new URL(String(u)).host))
    expect([...hosts]).toEqual(["www.googleapis.com"])
  })

  it("descobre o canal pelo @ do link configurado (decodificando acentos)", async () => {
    const fetchMock = stubYouTube()
    await call()
    const channelUrl = new URL(String(fetchMock.mock.calls[0][0]))
    expect(channelUrl.searchParams.get("forHandle")).toBe("@Revocast-AtléticaRevoada")
  })

  it("devolve inscritos como null quando o canal os oculta", async () => {
    stubYouTube({
      channels: () => json({ items: [{ id: "UC1", contentDetails: { relatedPlaylists: { uploads: "UU1" } }, statistics: { videoCount: "1", viewCount: "2", subscriberCount: "9", hiddenSubscriberCount: true } }] }),
      playlistItems: () => json({ items: [playlistItem("a")] }),
      videos: () => json({ items: [] }),
    })
    const res = await call()
    expect(res.body.stats.subscriberCount).toBeNull()
  })

  it.each([
    ["canal com erro HTTP", { channels: () => json({}, false) }],
    ["canal inexistente", { channels: () => json({ items: [] }) }],
    ["playlist com erro HTTP", { playlistItems: () => json({}, false) }],
    ["detalhes com erro HTTP", { videos: () => json({}, false) }],
    ["exceção de rede", { channels: () => { throw new Error(`falha ${FAKE_KEY}`) } }],
  ])("responde 502 genérico em %s, sem vazar a chave nem o erro interno", async (_case, overrides) => {
    stubYouTube(overrides as any)
    const res = await call()
    expect(res.status).toBe(502)
    expect(typeof res.body.error).toBe("string")
    expect(JSON.stringify(res.body)).not.toContain(FAKE_KEY)
  })
})
