import { expect, test, type Page } from "@playwright/test";
import { cadastrarEquipe, entrarComo, tokens } from "./tokens";

async function semTransbordar(page: Page) {
  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ request }) => { await cadastrarEquipe(request); });

async function criteriosLegiveis(page: Page) {
  const criterios = page.locator("fieldset label.checkbox-label");
  await expect(criterios).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    const rotulo = criterios.nth(i);
    const caixa = rotulo.locator('input[type="checkbox"]');
    const [rotuloCaixa, caixaCaixa] = await Promise.all([
      rotulo.boundingBox(),
      caixa.boundingBox(),
    ]);
    expect(caixaCaixa?.width ?? 999).toBeLessThanOrEqual(24);
    expect((caixaCaixa?.x ?? 999) - (rotuloCaixa?.x ?? 0)).toBeLessThanOrEqual(2);
    expect(rotuloCaixa?.height ?? 999).toBeLessThanOrEqual(50);
  }
}

test("Caçador agente: comando, login confirmado, candidatos e papéis", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().admin);
  await page.goto("/cacador", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: /Caçador de RFQs/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nova busca" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Módulos" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
  await criteriosLegiveis(page);
  await expect(page.getByText(/senha do portal nunca/i)).toBeVisible();
  await page.getByRole("button", { name: "Enviar comando" }).click();
  await expect(page.getByText(/Aguardando seu login/).first()).toBeVisible();
  await page.getByRole("button", { name: "Já loguei, pode buscar" }).first().click();
  await expect(page.getByText(/SIM-001/).first()).toBeVisible();
  await expect(page.getByText(/Evidência:/).first()).toBeVisible();
  await semTransbordar(page);

  for (const papel of ["procurement", "processos", "estagiaria"] as const) {
    await entrarComo(page, tokens()[papel]);
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("link", { name: /Caçador de RFQs/ })).toHaveCount(0);
    await page.goto("/cacador", { waitUntil: "networkidle" });
    if (papel === "procurement") {
      await expect(page).toHaveURL(/\/workspace/);
    } else {
      await expect(page.getByText(/não acessa o Caçador/)).toBeVisible();
    }
    await expect(page.getByText(/SIM-001/)).toHaveCount(0);
  }
});

test("Caçador agente em 390px não transborda e comandar tem alvo de toque", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().admin);
  await page.goto("/cacador", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Nova busca" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Módulos" })).toBeVisible();
  await criteriosLegiveis(page);
  await semTransbordar(page);
  const enviar = page.getByRole("button", { name: "Enviar comando" });
  const caixa = await enviar.boundingBox();
  expect(caixa?.height ?? 0).toBeGreaterThanOrEqual(44);
  await enviar.click();
  await expect(page.getByRole("button", { name: "Já loguei, pode buscar" }).first()).toBeVisible();
  await semTransbordar(page);
});
