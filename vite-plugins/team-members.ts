// Plugin do Vite: entrega ao site a lista de integrantes da página Equipe como o módulo virtual
// "virtual:team-members", resolvida em TEMPO DE BUILD a partir de (nesta ordem):
//   1. variável TEAM_MEMBERS (painel da Vercel, ou .env.local no computador), quando preenchida;
//   2. arquivo src/domains/team/members.json.
// Lista inválida faz o build falhar com a lista de problemas (a página não é publicada errada).
// Foto local que não existe em public/images/team/ gera aviso (a página mostra o espaço reservado).
// TEAM_MEMBERS NÃO é segredo: nomes, funções e fotos vão para o site público.
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { loadEnv, type Plugin } from "vite"
import { isPhotoUrl, resolveMembers, type MembersResult } from "../src/domains/team/members-source.ts"

export const VIRTUAL_ID = "virtual:team-members"
const RESOLVED_ID = `\0${VIRTUAL_ID}`
export const ENV_NAME = "TEAM_MEMBERS"
export const MEMBERS_FILE = "src/domains/team/members.json"
export const PHOTOS_DIR = "public/images/team"

type Options = {
  /** Raiz do projeto (padrão: a raiz do Vite). */
  root?: string
  /** Lê variáveis (injetável nos testes). Padrão: loadEnv do Vite (process.env + arquivos .env*), só com prefixo TEAM_. */
  readEnv?: (mode: string, root: string) => Record<string, string>
}

/** Monta o código do módulo virtual. Exportado para os testes. */
export function moduleCode(result: MembersResult) {
  return `// Gerado em tempo de build por vite-plugins/team-members.ts (origem: ${result.source === "env" ? ENV_NAME : MEMBERS_FILE})\nexport default ${JSON.stringify(result.members)}\n`
}

/** Fotos locais citadas que não existem em public/images/team/. */
export function missingPhotos(result: MembersResult, root: string) {
  return result.members
    .filter((m) => m.photo && !isPhotoUrl(m.photo) && !existsSync(resolve(root, PHOTOS_DIR, m.photo)))
    .map((m) => `${m.name}: ${m.photo}`)
}

export function teamMembersPlugin(options: Options = {}): Plugin {
  let root = options.root ?? process.cwd()
  let mode = "production"
  const readEnv = options.readEnv ?? ((m: string, r: string) => loadEnv(m, r, "TEAM_"))

  return {
    name: "revocast:team-members",
    configResolved(config) {
      root = options.root ?? config.root
      mode = config.mode
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined
    },
    load(id) {
      if (id !== RESOLVED_ID) return undefined
      const file = resolve(root, MEMBERS_FILE)
      this.addWatchFile(file) // no `npm run dev`, editar o arquivo recarrega a página
      const env = readEnv(mode, root)[ENV_NAME]
      const fileText = existsSync(file) ? readFileSync(file, "utf8") : "[]"
      const result = resolveMembers({ env, fileText })
      if (result.errors.length) {
        const origin = result.source === "env" ? `variável ${ENV_NAME}` : MEMBERS_FILE
        throw new Error(`Equipe inválida (${origin}):\n  - ${result.errors.join("\n  - ")}`)
      }
      for (const missing of missingPhotos(result, root)) {
        this.warn(`foto não encontrada em ${PHOTOS_DIR}/ (a página mostra o espaço reservado) — ${missing}`)
      }
      return moduleCode(result)
    },
  }
}
