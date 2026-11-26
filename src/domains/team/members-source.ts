// Origem dos integrantes da página Equipe: lê e valida a lista vinda da variável TEAM_MEMBERS (Vercel ou .env.local)
// ou do arquivo members.json. Função pura (sem Node nem navegador): roda no build, pelo plugin em
// vite-plugins/team-members.ts, e nos testes. Dado inválido vira erro de build, não página errada.

/** Integrante como vem da configuração: `photo` é o nome do arquivo em public/images/team/ ou um link https://. */
export type MemberInput = {
  name: string
  role: string
  photo: string
  tagline?: string
  instagram?: string
}

export type MembersResult = { members: MemberInput[]; errors: string[]; source: "env" | "file" }

export const memberLimits = { name: 60, role: 60, tagline: 140, photo: 300, max: 200 }

const FIELDS = ["name", "role", "photo", "tagline", "instagram"] as const
const PHOTO_FILE = /^[A-Za-z0-9][A-Za-z0-9._ -]*\.(?:jpe?g|png|webp|avif|gif|svg)$/i
const INSTAGRAM = /^[A-Za-z0-9._]{1,30}$/

function validHttpsUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === "https:" && url.hostname.includes(".")
  } catch {
    return false
  }
}

/** true quando a foto é um link (não um arquivo em public/images/team/). */
export const isPhotoUrl = (photo: string) => /^https:\/\//i.test(photo)

function validate(raw: Record<string, unknown>, where: string): { member?: MemberInput; errors: string[] } {
  const errors: string[] = []
  const text = (key: (typeof FIELDS)[number]) => {
    const value = raw[key]
    if (value === undefined || value === null) return ""
    if (typeof value !== "string") {
      errors.push(`${where}: "${key}" precisa ser texto`)
      return ""
    }
    return value.trim()
  }
  for (const key of Object.keys(raw)) {
    if (!(FIELDS as readonly string[]).includes(key)) errors.push(`${where}: campo desconhecido "${key}" (use ${FIELDS.join(", ")})`)
  }
  const name = text("name")
  const role = text("role")
  const photo = text("photo")
  const tagline = text("tagline")
  const instagram = text("instagram").replace(/^@/, "")

  if (!name) errors.push(`${where}: "name" (nome) é obrigatório`)
  else if (name.length > memberLimits.name) errors.push(`${where}: nome com mais de ${memberLimits.name} letras`)
  if (!role) errors.push(`${where}: "role" (função) é obrigatório`)
  else if (role.length > memberLimits.role) errors.push(`${where}: função com mais de ${memberLimits.role} letras`)
  if (photo) {
    if (photo.length > memberLimits.photo) errors.push(`${where}: foto com caminho longo demais`)
    else if (/^http:\/\//i.test(photo)) errors.push(`${where}: link da foto sem HTTPS (${photo.slice(0, 40)}…)`)
    else if (isPhotoUrl(photo) && !validHttpsUrl(photo)) errors.push(`${where}: link da foto inválido (${photo.slice(0, 40)})`)
    else if (!isPhotoUrl(photo) && !PHOTO_FILE.test(photo)) {
      errors.push(`${where}: foto "${photo}" inválida; use só o nome do arquivo de public/images/team/ (jpg, png, webp, avif, gif ou svg, sem pastas) ou um link https://`)
    }
  }
  if (tagline.length > memberLimits.tagline) errors.push(`${where}: frase com mais de ${memberLimits.tagline} letras`)
  if (instagram && !INSTAGRAM.test(instagram)) errors.push(`${where}: Instagram "${instagram}" inválido (só o usuário, sem @ nem link)`)

  if (errors.length) return { errors }
  const member: MemberInput = { name, role, photo }
  if (tagline) member.tagline = tagline
  if (instagram) member.instagram = instagram
  return { member, errors }
}

/**
 * Formato de linha, para digitar no painel da Vercel: uma pessoa por linha, campos separados por "|":
 *   Nome | Função | foto.jpg | frase (opcional) | instagram (opcional)
 * Linhas vazias e começadas por "#" são ignoradas.
 */
function parseLines(text: string): Array<{ raw: Record<string, unknown>; where: string }> {
  return text
    .split(/\r?\n/)
    .map((line, i) => ({ line: line.trim(), n: i + 1 }))
    .filter(({ line }) => line && !line.startsWith("#"))
    .map(({ line, n }) => {
      const parts = line.split("|").map((p) => p.trim())
      while (parts.length > 1 && parts[parts.length - 1] === "") parts.pop() // "|" sobrando no fim não conta
      const raw: Record<string, unknown> = { name: parts[0], role: parts[1], photo: parts[2], tagline: parts[3], instagram: parts[4] }
      if (parts.length > FIELDS.length) raw.extra = parts.slice(FIELDS.length).join(" | ")
      for (const key of Object.keys(raw)) if (raw[key] === undefined || raw[key] === "") delete raw[key]
      return { raw, where: `linha ${n}` }
    })
}

/** Lê o texto (JSON em lista ou formato de linha) e valida cada integrante. A ordem do texto é a ordem na página. */
export function parseMembersText(text: string, source: MembersResult["source"]): MembersResult {
  const trimmed = text.trim()
  let entries: Array<{ raw: Record<string, unknown>; where: string }>
  // Começa com [ ou { e a primeira linha não tem "|": é JSON. ("[Convidado] Ana | …" é formato de linha.)
  const looksJson = (trimmed.startsWith("[") || trimmed.startsWith("{")) && !trimmed.split(/\r?\n/)[0].includes("|")
  if (looksJson) {
    let data: unknown
    try {
      data = JSON.parse(trimmed)
    } catch (error) {
      return { members: [], errors: [`JSON inválido: ${error instanceof Error ? error.message : String(error)}`], source }
    }
    if (!Array.isArray(data)) return { members: [], errors: ["o JSON precisa ser uma lista: [ { \"name\": …, \"role\": …, \"photo\": … }, … ]"], source }
    entries = data.map((item, i) => ({
      raw: typeof item === "object" && item !== null && !Array.isArray(item) ? (item as Record<string, unknown>) : { invalid: item },
      where: `integrante ${i + 1}`,
    }))
  } else {
    entries = parseLines(trimmed)
  }

  const members: MemberInput[] = []
  const errors: string[] = []
  for (const { raw, where } of entries) {
    const result = validate(raw, where)
    errors.push(...result.errors)
    if (result.member) members.push(result.member)
  }
  if (entries.length === 0) errors.push("a lista de integrantes está vazia")
  if (entries.length > memberLimits.max) errors.push(`mais de ${memberLimits.max} integrantes`)
  return { members: errors.length ? [] : members, errors, source }
}

/**
 * Decide a origem: a variável TEAM_MEMBERS, quando preenchida, substitui o arquivo inteiro
 * (assim dá para trocar a equipe pelo painel da Vercel sem commit). Vazia ou ausente: vale o arquivo.
 */
export function resolveMembers({ env, fileText }: { env?: string; fileText: string }): MembersResult {
  if (env && env.trim()) return parseMembersText(env, "env")
  return parseMembersText(fileText, "file")
}
