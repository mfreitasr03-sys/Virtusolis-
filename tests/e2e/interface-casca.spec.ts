import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, importarBaseExemplo, tokens } from "./tokens";

test.beforeEach(async ({ request }) => {
  await cadastrarEquipe(request);
  await importarBaseExemplo(request);
});

test("casca desktop mostra módulos do protótipo e atalhos do administrador", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });

  const menu = page.getByRole("navigation", { name: "Módulos" });
  for (const nome of [
    "Dashboard",
    "Caçador de RFQs, manual",
    "RFQ Intelligence",
    "BD Radar",
    "Technical Translator",
    "Pipeline Intelligence",
    "Technical Knowledge",
    "Workspace",
    "#geral-virtusolis",
    "#cotacoes-rfq",
    "#comex-importacao",
    "#bd-operadoras",
    "Pessoas e papéis",
    "Importar base",
    "Backup",
  ]) {
    await expect(menu.getByRole("link", { name: nome, exact: true })).toBeVisible();
  }
  await expect(menu.getByText("Manual", { exact: true })).toBeVisible();
  await expect(page.getByText(/Conectado:/)).toBeVisible();
  await expect(page.locator("body")).not.toContainText("@exemplo.test");

  await menu.getByRole("link", { name: "Caçador de RFQs" }).click();
  await expect(page.getByRole("heading", { name: "Caçador de RFQs" })).toBeVisible();
  await expect(page.getByText(/fluxo é manual/i)).toBeVisible();
  await expect(page.getByText(/não busca em portais/i)).toBeVisible();
  await expect(page.getByText(/não há monitoramento ou conector/i)).toBeVisible();
});

test("casca celular tem cinco itens, Mais abre o restante e nada transborda", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });

  const menu = page.getByRole("navigation", { name: "Módulos" });
  for (const nome of ["Dashboard", "BD Radar", "RFQ Intelligence", "Pipeline Intelligence"]) {
    const link = menu.getByRole("link", { name: nome, exact: true });
    await expect(link).toBeVisible();
    const caixa = await link.boundingBox();
    expect(caixa?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  const posicoes = await Promise.all(
    ["Dashboard", "BD Radar", "RFQ Intelligence", "Pipeline Intelligence"].map(async (nome) =>
      (await menu.getByRole("link", { name: nome, exact: true }).boundingBox())?.x ?? -1,
    ),
  );
  expect(posicoes).toEqual([...posicoes].sort((a, b) => a - b));
  const mais = menu.getByRole("button", { name: "Mais" });
  expect((await mais.boundingBox())?.x ?? 0).toBeGreaterThan(posicoes[3]);
  await expect(mais).toBeVisible();
  expect((await mais.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(menu.getByRole("link", { name: "Workspace", exact: true })).toBeHidden();

  await mais.click();
  for (const nome of [
    "Caçador de RFQs, manual",
    "Technical Translator",
    "Technical Knowledge",
    "Workspace",
    "#bd-operadoras",
    "Pessoas e papéis",
    "Importar base",
    "Backup",
  ]) {
    await expect(menu.getByRole("link", { name: nome, exact: true })).toBeVisible();
  }

  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  await menu.getByRole("link", { name: "#bd-operadoras", exact: true }).click();
  await expect(page).toHaveURL(/\/workspace\?canal=%23bd-operadoras/);
  await expect(page.getByRole("button", { name: "#bd-operadoras" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Mensagem em #bd-operadoras")).toBeVisible();

  await page.getByRole("button", { name: "Mais" }).click();
  await menu.getByRole("link", { name: "#cotacoes-rfq", exact: true }).click();
  await expect(page).toHaveURL(/\/workspace\?canal=%23cotacoes-rfq/);
  await expect(page.getByRole("button", { name: "#cotacoes-rfq" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Mensagem em #cotacoes-rfq")).toBeVisible();

  await page.getByRole("button", { name: "#geral-virtusolis" }).click();
  await expect(page).toHaveURL(/\/workspace\?canal=%23geral-virtusolis/);
  await expect(page.getByLabel("Mensagem em #geral-virtusolis")).toBeVisible();
});

test("atalhos de importar, backup e pessoas só aparecem para quem pode usar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().comercial);
  await page.goto("/", { waitUntil: "networkidle" });

  const menu = page.getByRole("navigation", { name: "Módulos" });
  await expect(menu.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Importar base" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Backup" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Pessoas e papéis" })).toHaveCount(0);
});
