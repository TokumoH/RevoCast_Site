/// <reference types="vite/client" />

// Integrantes da página Equipe, resolvidos no build por vite-plugins/team-members.ts (TEAM_MEMBERS ou members.json).
declare module "virtual:team-members" {
  const members: import("./domains/team/members-source").MemberInput[]
  export default members
}
