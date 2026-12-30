import { expect, test, type Page } from "@playwright/test";
import { cadastrarEquipe, entrarComo, tokens } from "./tokens";

async function semTransbordar(page: Page) {
  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ request }) => { await cadastrarEquipe(request); });

test("Gestão 90 dias só aparece para administrador e diretora; tarefa pessoal só do administrador", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });
  const menu = page.getByRole("navigation", { name: "Módulos" });
  await menu.getByRole("link", { name: "Gestão 90 dias", exact: true }).click();
  await expect(page).toHaveURL(/\/gestao-90-dias$/);
  await expect(page.getByRole("heading", { name: "Scorecard da avaliação ponderada" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Plano 30 / 60 / 90" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Handoff Comercial → Compras" })).toBeVisible();
  await expect(page.getByLabel("Minha tarefa individual Frictape")).toBeVisible();
  await semTransbordar(page);

  await entrarComo(page, tokens().diretora);
  await page.goto("/gestao-90-dias", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Scorecard da avaliação ponderada" })).toBeVisible();
  await expect(page.getByLabel("Minha tarefa individual Frictape")).toHaveCount(0);

  for (const papel of ["comercial", "procurement", "processos", "estagiaria"] as const) {
    await entrarComo(page, tokens()[papel]);
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("link", { name: "Gestão 90 dias", exact: true })).toHaveCount(0);
    await page.goto("/gestao-90-dias", { waitUntil: "networkidle" });
    if (papel === "procurement") {
      await expect(page).toHaveURL(/\/workspace/);
    } else {
      await expect(page.getByText(/restrita ao administrador e à diretora/)).toBeVisible();
    }
    await expect(page.getByRole("heading", { name: "Scorecard da avaliação ponderada" })).toHaveCount(0);
  }
});

test("Gestão 90 dias em 390px não transborda e grava scorecard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().admin);
  await page.goto("/gestao-90-dias", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Gestão 90 dias", exact: true })).toBeVisible();
  await semTransbordar(page);
  const gravar = page.getByRole("button", { name: "Gravar Gestão 90 dias" });
  await expect(gravar).toBeVisible();
  const caixa = await gravar.boundingBox();
  expect(caixa?.height ?? 0).toBeGreaterThanOrEqual(44);
  await gravar.click();
  await expect(page.getByText("Gestão 90 dias gravada.")).toBeVisible();
  await semTransbordar(page);
});
