// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { links } from "@/shared/config/links"
import { useHashRoute } from "./useHashRoute"

const go = (hash: string) => act(() => {
  window.location.hash = hash
  window.dispatchEvent(new HashChangeEvent("hashchange"))
})

afterEach(() => { window.location.hash = "" })

describe("useHashRoute", () => {
  it.each([
    [links.pages.cloud, "cloud"],
    [links.pages.voting, "voting"],
    [links.pages.team, "team"],
    [links.anchors.about, "home"],
    ["#/inexistente", "home"],
    ["", "home"],
  ])("%s → %s", (hash, route) => {
    window.location.hash = hash
    const { result } = renderHook(() => useHashRoute())
    expect(result.current).toBe(route)
  })

  it("acompanha a troca de rota sem recarregar a página", () => {
    const { result } = renderHook(() => useHashRoute())
    expect(result.current).toBe("home")
    go(links.pages.voting)
    expect(result.current).toBe("voting")
    go(links.anchors.contact)
    expect(result.current).toBe("home")
  })
})
