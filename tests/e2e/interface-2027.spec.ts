import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, importarBaseExemplo, tokens } from "./tokens";

test.beforeEach(async ({ request }) => {
  await cadastrarEquipe(request);
  await importarBaseExemplo(request);
});

test("casca 2027 desktop flutua em vidro e destaca a página atual em pílula", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });

  const menu = page.getByRole("navigation", { name: "Módulos" });
  const caixaMenu = await menu.boundingBox();
  expect(caixaMenu?.x ?? 0).toBeGreaterThan(0);
  expect(caixaMenu?.y ?? 0).toBeGreaterThan(0);
  const raioMenu = await menu.evaluate((nav) => Number.parseFloat(getComputedStyle(nav).borderTopLeftRadius));
  expect(raioMenu).toBeGreaterThanOrEqual(24);

  const atual = menu.getByRole("link", { name: "Dashboard", exact: true });
  await expect(atual).toHaveAttribute("aria-current", "page");
  const raioAtual = await atual.evaluate((link) => Number.parseFloat(getComputedStyle(link).borderTopLeftRadius));
  expect(raioAtual).toBeGreaterThanOrEqual(40);
});

test("casca 2027 celular vira pílula flutuante sem transbordar e Mais continua abrindo", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });

  const menu = page.getByRole("navigation", { name: "Módulos" });
  const caixaMenu = await menu.boundingBox();
  expect(caixaMenu?.x ?? 0).toBeGreaterThan(0);
  expect((caixaMenu?.x ?? 0) + (caixaMenu?.width ?? 0)).toBeLessThan(390);
  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  await menu.getByRole("button", { name: "Mais" }).click();
  await expect(menu.getByRole("link", { name: "Workspace", exact: true })).toBeVisible();
});
