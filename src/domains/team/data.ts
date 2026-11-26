import { teamPhoto } from "@/shared/config/images"
import teamMembers from "virtual:team-members"
import { isPhotoUrl } from "./members-source"
import type { Member } from "./model"

// ✏️ Textos da página Equipe (topo, seção de integrantes e faixa que corre).
export const teamCopy = {
  eyebrow: "Equipe",
  title: "A galera por trás",
  highlight: "do microfone.",
  text: "O RevoCast é feito por estudantes da Atlética Revoada: gente que pesquisa, grava, edita, ri junto e transforma conversa em episódio.",
  groupAlt: "Foto de toda a equipe do RevoCast reunida no estúdio",
  groupLabel: "Adicione a foto da equipe toda",
  logoAlt: "Logo do RevoCast: um pombo musculoso de óculos falando ao microfone",
  membersEyebrow: "Integrantes",
  membersTitle: "Conheça o time",
  membersNote: "passa o mouse nos cartões ↓",
  photoAlt: (name: string) => `Foto de ${name}`,
  photoLabel: "Adicione a foto",
  countLabel: "integrantes", // aparece como selo no topo: "10 integrantes"
}

// ✏️ Palavras da faixa que corre entre o topo e os integrantes.
export const teamTicker = ["Bastidores", "Câmera", "Áudio", "Edição", "Risada"]

/**
 * ✏️ INTEGRANTES — não ficam mais neste arquivo. Para adicionar, remover ou reordenar pessoas, use UMA das opções
 * (não precisa mexer no código; a grade se reorganiza sozinha):
 *   1. Variável TEAM_MEMBERS no painel da Vercel (Settings > Environment Variables) e um novo deploy; ou
 *   2. Arquivo src/domains/team/members.json.
 * A variável, quando preenchida, substitui o arquivo. Formatos e exemplos: README, seção "Página Equipe".
 * Foto: nome do arquivo em public/images/team/ ou um link https://. Vazia = espaço reservado.
 */
export const members: Member[] = teamMembers.map((member) => ({
  ...member,
  photo: isPhotoUrl(member.photo) ? member.photo : teamPhoto(member.photo),
}))
