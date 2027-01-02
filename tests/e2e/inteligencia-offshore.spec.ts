import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, tokens } from "./tokens";

test.beforeEach(async ({ request }) => { await cadastrarEquipe(request); });

test("menu mostra Inteligência Offshore para comercial e esconde de procurement", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().comercial);
  await page.goto("/", { waitUntil: "networkidle" });
  const menu = page.getByRole("navigation", { name: "Módulos" });
  await expect(menu.getByRole("link", { name: "Inteligência Offshore" }))
    .toBeVisible();
  await menu.getByRole("link", { name: "Inteligência Offshore" }).click();
  await expect(page.getByRole("heading",
    { name: "Inteligência Offshore", exact: true })).toBeVisible();
  await expect(page.getByText("Como ler esta base")).toBeVisible();
  await expect(page.getByText("não é censo validado")).toBeVisible();
  await page.getByRole("tab", { name: "Ativos" }).click();
  await expect(page.getByLabel("Mostrar inativos")).toBeVisible();

  await entrarComo(page, tokens().procurement);
  await page.goto("/inteligencia-offshore", { waitUntil: "networkidle" });
  await expect(page).toHaveURL(/\/workspace/);
  await expect(page.getByRole("link", { name: "Inteligência Offshore" }))
    .toHaveCount(0);
});

test("celular: módulo fica em Mais e não transborda", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().comercial);
  await page.goto("/inteligencia-offshore", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading",
    { name: "Inteligência Offshore", exact: true })).toBeVisible();
  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth,
      document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
