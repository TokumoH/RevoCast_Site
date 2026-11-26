import { defineConfig, mergeConfig } from "vitest/config"
import viteConfig from "./vite.config.ts"

// Reaproveita a configuração do Vite (alias "@", plugin React) para os testes rodarem como o site é montado.
// Ambiente padrão: Node (lógica pura, função serverless, scripts). Testes de hooks/DOM declaram
// `// @vitest-environment jsdom` na primeira linha.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.ts", "scripts/**/*.test.mjs", "vite-plugins/**/*.test.ts"],
      environment: "node",
      restoreMocks: true,
      unstubGlobals: true,
      unstubEnvs: true,
    },
  }),
)
