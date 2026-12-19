import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function ler(caminho: string) {
  return readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");
}

describe("uso local da leitura com IA", () => {
  it("npm run start usa a entrada com IA simulada", () => {
    const pacote = JSON.parse(ler("package.json")) as { scripts: { start: string } };
    expect(pacote.scripts.start).toContain("tests/e2e/worker-e2e.ts");
  });

  it("configuração e docs avisam que o binding AI acessa a Cloudflare real mesmo com --local", () => {
    for (const caminho of ["wrangler.jsonc", "scripts/servidor-e2e.mjs", "README.md", "docs/ARQUITETURA.md"]) {
      expect(ler(caminho)).toContain("may incur usage charges even in local dev");
    }
  });
});
