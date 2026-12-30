import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, limparItens, tokens } from "./tokens";

test.beforeEach(async ({ request }) => {
  await cadastrarEquipe(request);
  await limparItens(request);
});

test("comercial pede pelo Pipeline, procurement cota, status volta ao Pipeline", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().comercial);
  await page.goto("/pipeline", { waitUntil: "networkidle" });
  await page.getByLabel("Conta", { exact: true }).fill("Conta Exemplo");
  await page.getByLabel("Título", { exact: true }).fill("Oportunidade exclusiva exemplo");
  await page.getByLabel(/Valor \(R\$/).fill("987654");
  await page.getByLabel(/Probabilidade/).fill("73");
  await page.getByLabel(/exclusiva\/single-source Frictape/).check();
  await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
  await expect(page.getByText("Oportunidade exclusiva exemplo")).toBeVisible();

  await page.getByRole("link", { name: "Pedir cotação" }).click();
  await expect(page).toHaveURL(/\/cotacoes\?origemTipo=oportunidade/);
  await expect(page.getByRole("heading", { name: "Nova cotação" })).toBeVisible();
  await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("Conta Exemplo");
  await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Oportunidade exclusiva exemplo");
  await page.getByLabel("Quantidade").fill("10 unidades");
  await page.getByLabel("Especificação").fill("Especificação exemplo");
  // Data no passado: a lista precisa destacar como vencida.
  await page.getByLabel("Data em que precisa da resposta").fill("2020-01-10");
  await page.getByRole("button", { name: "Criar cotação" }).click();
  await expect(page.getByText(/Cotação criada como Nova/)).toBeVisible();
  await expect(page.getByText("Vencida", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Solicitar cotação" }).click();
  await expect(page.getByRole("article").getByText("Solicitada", { exact: true })).toBeVisible();

  // Procurement vê a cotação, sem valor de venda nem probabilidade.
  await entrarComo(page, tokens().procurement);
  await page.goto("/cotacoes", { waitUntil: "networkidle" });
  await expect(page.getByText("Oportunidade exclusiva exemplo")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("987.654");
  await expect(page.locator("main")).not.toContainText("73%");
  await page.getByRole("button", { name: "Começar cotação" }).click();
  await expect(page.getByRole("article").getByText("Em cotação", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Editar e histórico" }).click();
  await expect(page.getByRole("heading", { name: "Editar cotação" })).toBeVisible();
  // Campos do Comercial travados para Compras.
  await expect(page.getByLabel("Título", { exact: true })).toBeDisabled();
  await page.getByLabel("Fabricante").fill("Fabricante Exemplo");
  await page.getByLabel("Custo", { exact: true }).fill("1250,50");
  await page.getByLabel(/Moeda/).fill("USD");
  await page.getByLabel("Incoterm").fill("FOB");
  await page.getByLabel("Lead time").fill("45 dias");
  // Validade no passado: depois de cotada, o alerta aparece.
  await page.getByLabel("Validade da cotação").fill("2020-02-01");
  await page.getByRole("button", { name: "Salvar e marcar cotada" }).click();
  await expect(page.getByRole("article").getByText("Cotada", { exact: true })).toBeVisible();
  await expect(page.getByText("Validade vencida", { exact: true })).toBeVisible();
  await expect(page.getByText(/custo USD/)).toBeVisible();

  // Comercial vê o status ligado no Pipeline.
  await entrarComo(page, tokens().comercial);
  await page.goto("/pipeline", { waitUntil: "networkidle" });
  await expect(page.getByText("Cotação: Cotada")).toBeVisible();
});

test("cotações no celular 390 sem transbordar; processos sem acesso", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().procurement);
  await page.goto("/cotacoes", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Cotações", exact: true })).toBeVisible();
  await expect(page.getByText(/fora do backup/)).toHaveCount(0);
  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  await entrarComo(page, tokens().processos);
  await page.goto("/cotacoes", { waitUntil: "networkidle" });
  await expect(page.getByText("Seu papel não acessa Cotações.")).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Módulos" });
  await expect(menu.getByRole("link", { name: "Cotações", exact: true })).toHaveCount(0);
});
