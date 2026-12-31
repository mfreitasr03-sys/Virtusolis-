import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, tokens } from "./tokens";

test.beforeEach(async ({ request }) => { await cadastrarEquipe(request); });

test("procurement só vê Cotações, Workspace e Knowledge, e URL direta cai no Workspace", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().procurement);
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page).toHaveURL(/\/workspace\?canal=%23cotacoes-rfq/);
  await expect(page.getByRole("heading", { name: "#cotacoes-rfq", exact: true })).toBeVisible();

  const menu = page.getByRole("navigation", { name: "Módulos" });
  await expect(menu.getByRole("link", { name: "Cotações", exact: true })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Workspace", exact: true })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Technical Knowledge" })).toBeVisible();
  for (const nome of ["Dashboard", "BD Radar", "RFQ Intelligence", "Pipeline Intelligence", "Caçador de RFQs, agente", "Technical Translator"]) {
    await expect(menu.getByRole("link", { name: nome })).toHaveCount(0);
  }
  await expect(menu.getByRole("link", { name: "#cotacoes-rfq" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "#comex-importacao" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "#geral-virtusolis" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "#bd-operadoras" })).toHaveCount(0);

  for (const caminho of ["/radar", "/rfq", "/pipeline", "/cacador", "/gestao-90-dias", "/pessoas", "/backup"]) {
    await page.goto(caminho, { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/workspace/);
  }

  await page.goto("/cotacoes", { waitUntil: "networkidle" });
  await expect(page).toHaveURL(/\/cotacoes$/);
  await expect(page.getByRole("heading", { name: "Cotações", exact: true })).toBeVisible();

  await page.goto("/conhecimento", { waitUntil: "networkidle" });
  await expect(page).toHaveURL(/\/conhecimento$/);

  await page.goto("/workspace?canal=%23geral-virtusolis", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "#cotacoes-rfq", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "#geral-virtusolis" })).toHaveCount(0);
});

test("procurement no celular não transborda e menu fica restrito", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().procurement);
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page).toHaveURL(/\/workspace/);
  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
