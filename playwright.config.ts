import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    launchOptions: {
      // O servidor de teste é local: nunca passar por proxy do ambiente.
      args: ["--no-proxy-server"],
      ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH }
        : {}),
    },
  },
  webServer: {
    // O teste de navegador roda sobre os arquivos de publicação servidos
    // pelo wrangler, os mesmos que serão publicados, com D1 local e
    // token assinado por chave gerada na hora (servidor-e2e.mjs).
    command: "node scripts/servidor-e2e.mjs",
    // Porta, não URL: a conferência por URL pode ser respondida por um
    // proxy do ambiente antes de o servidor subir.
    port: 3100,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
