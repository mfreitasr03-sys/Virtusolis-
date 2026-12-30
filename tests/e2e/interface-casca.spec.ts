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
    "Caçador de RFQs, agente",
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
  await expect(menu.getByText("Agente", { exact: true })).toBeVisible();
  await expect(page.getByText(/Conectado:/)).toBeVisible();
  await expect(page.locator("body")).not.toContainText("@exemplo.test");

  await menu.getByRole("link", { name: "Caçador de RFQs" }).click();
  await expect(page.getByRole("heading", { name: "Caçador de RFQs" })).toBeVisible();
  await expect(page.getByText(/portal simulado/i).first()).toBeVisible();
  await expect(page.getByText(/nenhum portal abre/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Enviar comando" })).toBeVisible();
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

  const rotulosBarra = await menu.evaluate((nav) =>
    [...nav.querySelectorAll(".nav-principal .nav-rotulo, .nav-mais-botao > span:last-child")]
      .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)
      .map((rotulo) => {
      const elemento = rotulo as HTMLElement;
      const estilo = getComputedStyle(elemento);
      return {
        texto: elemento.innerText.trim(),
        linhas: elemento.getClientRects().length,
        altura: elemento.getBoundingClientRect().height,
        alturaLinha: Number.parseFloat(estilo.lineHeight),
        quebra: estilo.whiteSpace,
      };
    }),
  );
  expect(rotulosBarra.map((rotulo) => rotulo.texto)).toEqual(["Início", "Radar", "RFQ", "Pipeline", "Mais"]);
  for (const rotulo of rotulosBarra) {
    expect(rotulo.linhas, rotulo.texto).toBe(1);
    expect(rotulo.altura, rotulo.texto).toBeLessThanOrEqual(rotulo.alturaLinha * 1.5);
    expect(rotulo.quebra, rotulo.texto).toBe("nowrap");
  }

  await mais.click();
  const fundoPainel = await menu.evaluate((nav) => getComputedStyle(nav).backgroundColor);
  expect(fundoPainel).toMatch(/^rgb\(/);
  const camada = page.locator(".nav-fundo");
  await expect(camada).toBeVisible();
  const fundoCamada = await camada.evaluate((elemento) => getComputedStyle(elemento).backgroundColor);
  expect(fundoCamada).toMatch(/^rgba\(0, 0, 0, 0\.[1-9]/);
  await camada.click({ position: { x: 20, y: 20 } });
  await expect(menu.getByRole("link", { name: "Workspace", exact: true })).toBeHidden();

  await mais.click();
  await page.keyboard.press("Escape");
  await expect(menu.getByRole("link", { name: "Workspace", exact: true })).toBeHidden();

  await mais.click();
  for (const nome of [
    "Caçador de RFQs, agente",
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
  await expect(menu.getByRole("link", { name: "Workspace", exact: true })).toBeHidden();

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
