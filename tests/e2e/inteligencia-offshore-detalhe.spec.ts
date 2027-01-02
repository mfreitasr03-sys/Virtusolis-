import { expect, test } from "@playwright/test";
import { entrarComo, tokens } from "./tokens";

test("Inteligência Offshore: Ver detalhe rola até o detalhe com muitos registros", async ({ page, request }) => {
  const ativos = Array.from({ length: 30 }, (_, i) => ({
    linha: i + 2,
    dados: {
      ID: `detalhe-${i + 1}`,
      País: "Brasil",
      "Unidade / nome comercial": `FPSO Detalhe ${i + 1}`,
      "Operador do campo / ativo": "Operadora Exemplo",
      Status: "Em operação",
    },
  }));
  const importada = await request.post("/api/inteligencia-offshore/confirmar", {
    headers: { cookie: tokens().admin, origin: "http://127.0.0.1:3100" },
    data: { ativos, projetos: [] },
  });
  expect(importada.ok()).toBeTruthy();

  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().admin);
  await page.goto("/inteligencia-offshore", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Ver detalhe" }).first().click();

  const detalhe = page.locator("section[aria-label^='Detalhe de FPSO Detalhe']");
  await expect(detalhe).toBeVisible();
  await expect
    .poll(async () => (await detalhe.boundingBox())?.y ?? 99999)
    .toBeLessThan(844);
  const caixa = await detalhe.boundingBox();
  expect(caixa?.y ?? -1).toBeGreaterThanOrEqual(-1);
});
