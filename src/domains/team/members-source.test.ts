import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { isPhotoUrl, parseMembersText, resolveMembers } from "./members-source"

const fileText = readFileSync(resolve(__dirname, "members.json"), "utf8")

describe("parseMembersText: JSON", () => {
  it("lê a lista mantendo a ordem e limpa espaços e o @ do Instagram", () => {
    const { members, errors } = parseMembersText(
      JSON.stringify([
        { name: "  Ana ", role: "Apresentação", photo: "ana.jpg", instagram: "@ana.souza" },
        { name: "Bruno", role: "Edição", photo: "" },
      ]),
      "file",
    )
    expect(errors).toEqual([])
    expect(members).toEqual([
      { name: "Ana", role: "Apresentação", photo: "ana.jpg", instagram: "ana.souza" },
      { name: "Bruno", role: "Edição", photo: "" },
    ])
  })

  it("o arquivo padrão (members.json) é válido", () => {
    const { members, errors } = parseMembersText(fileText, "file")
    expect(errors).toEqual([])
    expect(members.length).toBeGreaterThan(0)
  })

  it.each([
    ["JSON quebrado", "[{", /JSON inválido/],
    ["objeto em vez de lista", '{"name":"Ana"}', /precisa ser uma lista/],
    ["lista vazia", "[]", /vazia/],
    ["sem nome", '[{"role":"Edição"}]', /"name" \(nome\) é obrigatório/],
    ["sem função", '[{"name":"Ana"}]', /"role" \(função\) é obrigatório/],
    ["campo desconhecido", '[{"name":"Ana","role":"x","foto":"a.jpg"}]', /campo desconhecido "foto"/],
    ["campo que não é texto", '[{"name":"Ana","role":7}]', /"role" precisa ser texto/],
    ["item que não é objeto", '["Ana"]', /campo desconhecido "invalid"/],
    ["nome longo demais", JSON.stringify([{ name: "a".repeat(61), role: "x" }]), /mais de 60 letras/],
    ["Instagram com link", '[{"name":"Ana","role":"x","instagram":"instagram.com/ana"}]', /Instagram .* inválido/],
  ])("recusa %s", (_case, text, message) => {
    const result = parseMembersText(text, "file")
    expect(result.members).toEqual([])
    expect(result.errors.join("\n")).toMatch(message)
  })

  it.each([
    ["caminho com pasta (../)", "../../private/x.jpg", /foto ".*" inválida/],
    ["subpasta", "fotos/ana.jpg", /foto ".*" inválida/],
    ["barra invertida", "fotos\\ana.jpg", /foto ".*" inválida/],
    ["dois-pontos", "c:ana.jpg", /foto ".*" inválida/],
    ["porcentagem", "ana%2F.jpg", /foto ".*" inválida/],
    ["aspas", 'an"a.jpg', /foto ".*" inválida/],
    ["interrogação", "ana?.jpg", /foto ".*" inválida/],
    ["extensão que não é imagem", "ana.html", /foto ".*" inválida/],
    ["link sem HTTPS", "http://exemplo.com/ana.jpg", /sem HTTPS/],
    ["link sem host", "https://", /link da foto inválido/],
    ["javascript:", "javascript:alert(1)", /foto ".*" inválida/],
    ["caminho longo (301 letras)", `${"a".repeat(297)}.jpg`, /caminho longo/],
    ["link com host sem domínio", "https://x/a.jpg", /link da foto inválido/],
  ])("recusa foto: %s", (_case, photo, message) => {
    const result = parseMembersText(JSON.stringify([{ name: "Ana", role: "x", photo }]), "file")
    expect(result.errors).toEqual([expect.stringMatching(message)])
  })

  it.each([
    // Números fixos (não memberLimits): se o limite mudar, o teste tem que mudar junto, de propósito.
    ["role", { name: "Ana", role: "r".repeat(61) }, /função com mais de 60/],
    ["tagline", { name: "Ana", role: "x", tagline: "t".repeat(141) }, /frase com mais de 140/],
  ])("recusa %s acima do limite e aceita no limite", (_field, item, message) => {
    expect(parseMembersText(JSON.stringify([item]), "file").errors).toEqual([expect.stringMatching(message)])
    const atLimit = { ...item, [_field]: String(item[_field as keyof typeof item]).slice(0, -1) }
    expect(parseMembersText(JSON.stringify([atLimit]), "file").errors).toEqual([])
  })

  it("recusa mais de 200 integrantes", () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ name: `P${i}`, role: "x" }))
    expect(parseMembersText(JSON.stringify(many), "file").errors).toEqual([expect.stringMatching(/mais de 200 integrantes/)])
    expect(parseMembersText(JSON.stringify(many.slice(1)), "file").errors).toEqual([])
  })

  it.each(["ana?x=1", 'an"a', "ana souza", "a".repeat(31), "https://instagram.com/ana"])("recusa Instagram %j", (instagram) => {
    expect(parseMembersText(JSON.stringify([{ name: "Ana", role: "x", instagram }]), "file").errors).toEqual([expect.stringMatching(/Instagram .* inválido/)])
  })

  it("aceita foto como arquivo de public/images/team/ ou link https://", () => {
    const { errors } = parseMembersText(JSON.stringify([
      { name: "A", role: "x", photo: "Ana Souza 2027.JPEG" },
      { name: "B", role: "x", photo: "https://exemplo.com/b.webp" },
    ]), "file")
    expect(errors).toEqual([])
    expect(isPhotoUrl("https://exemplo.com/b.webp")).toBe(true)
    expect(isPhotoUrl("b.webp")).toBe(false)
  })

  it("link sem HTTPS tem mensagem própria", () => {
    const { errors } = parseMembersText('[{"name":"Ana","role":"x","photo":"http://exemplo.com/a.jpg"}]', "file")
    expect(errors).toEqual([expect.stringContaining("sem HTTPS")])
  })

  it("com qualquer erro, nenhuma lista parcial é publicada", () => {
    const result = parseMembersText('[{"name":"Ana","role":"x"},{"name":"Bia"}]', "file")
    expect(result.members).toEqual([])
    expect(result.errors).toHaveLength(1)
  })

  it("junta todos os problemas, com a posição de cada um", () => {
    const { errors } = parseMembersText('[{"name":"Ana"},{"role":"x","photo":"../a.jpg"}]', "file")
    expect(errors).toEqual([
      'integrante 1: "role" (função) é obrigatório',
      'integrante 2: "name" (nome) é obrigatório',
      expect.stringContaining("integrante 2: foto"),
    ])
  })
})

describe("parseMembersText: formato de linha (painel da Vercel)", () => {
  it("uma pessoa por linha, campos com |, ignora linhas vazias e comentários", () => {
    const text = "# equipe 2027\r\nAna | Apresentação | ana.jpg | Fala muito | @ana\n\n  Bruno | Edição  \n"
    expect(parseMembersText(text, "env")).toEqual({
      source: "env",
      errors: [],
      members: [
        { name: "Ana", role: "Apresentação", photo: "ana.jpg", tagline: "Fala muito", instagram: "ana" },
        { name: "Bruno", role: "Edição", photo: "" },
      ],
    })
  })

  it("linha começando com [ é formato de linha, não JSON", () => {
    const { members, errors } = parseMembersText("[Convidado] Ana | Apresentação\nBruno | Edição", "env")
    expect(errors).toEqual([])
    expect(members.map((m) => m.name)).toEqual(["[Convidado] Ana", "Bruno"])
  })

  it("| sobrando no fim é ignorado, um ou vários", () => {
    expect(parseMembersText("Ana | x |\nBia | y | | | | | |", "env").errors).toEqual([])
  })

  it("aponta o número da linha e recusa campos a mais", () => {
    const { errors } = parseMembersText("Ana | x\nBia\nCaio | y | c.jpg | frase | caio | sobra", "env")
    expect(errors).toEqual(['linha 2: "role" (função) é obrigatório', expect.stringMatching(/^linha 3: campo desconhecido "extra"/)])
  })
})

describe("resolveMembers", () => {
  it("a variável TEAM_MEMBERS, quando preenchida, substitui o arquivo", () => {
    const result = resolveMembers({ env: "Ana | Apresentação", fileText })
    expect(result.source).toBe("env")
    expect(result.members.map((m) => m.name)).toEqual(["Ana"])
  })

  it.each([undefined, "", "   \n "])("variável vazia (%j) usa o arquivo", (env) => {
    expect(resolveMembers({ env, fileText }).source).toBe("file")
  })

  it("variável inválida não cai no arquivo em silêncio: devolve os erros", () => {
    const result = resolveMembers({ env: "[{", fileText })
    expect(result.source).toBe("env")
    expect(result.errors).not.toEqual([])
  })
})
