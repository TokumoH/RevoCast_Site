import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import { teamMembersPlugin } from "./vite-plugins/team-members.ts"
import path from "node:path"

export default defineConfig({
  base: "./",
  plugins: [react(), teamMembersPlugin()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
})
