import { expect, test, type Page } from "@playwright/test";
import { entrarComo, importarBaseExemplo, tokens } from "./tokens";

// RFQ e Pipeline consultam a API ao abrir: entra como administrador fictício.
test.beforeEach(async ({ page, request }) => {
  await importarBaseExemplo(request);
  await entrarComo(page, tokens().admin);
});

// Arquivos de publicação servidos pelo wrangler (ver playwright.config.ts):
// endereços atuais valem abrindo direto, recarregando e voltando/avançando.
const ROUTES = ["/", "/radar", "/rfq", "/tradutor", "/pipeline", "/conhecimento", "/workspace"];
const WIDTHS = [1280, 390];

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

for (const width of WIDTHS) {
  test(`abrir direto e recarregar cada endereço em ${width}px`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const route of ROUTES) {
      const response = await page.goto(route, { waitUntil: "networkidle" });
      expect(response?.status(), `${route} abre direto`).toBe(200);
      const reloaded = await page.reload({ waitUntil: "networkidle" });
      expect(reloaded?.status(), `${route} recarrega`).toBe(200);
      await expect(page.locator("main")).toBeVisible();
    }
    expect(errors, `endereços em ${width}px sem erro de hidratação`).toEqual([]);
  });

  test(`/radar/ com filtro e conta redireciona mantendo o endereço em ${width}px`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/radar/?q=Operadora&conta=operadora-exemplo", {
      waitUntil: "networkidle",
    });
    await expect(page).toHaveURL(/\/radar\?q=Operadora&conta=operadora-exemplo$/);
    await expect(page.locator("article.card h2").first()).toHaveText("Operadora Exemplo");
    await expect(page.getByLabel("Buscar conta")).toHaveValue("Operadora");
    await expect(page.locator(".account-list article.card")).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test(`voltar e avançar entre contas do Radar em ${width}px`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/radar?conta=operadora-exemplo", { waitUntil: "networkidle" });
    await expect(page.locator("article.card h2").first()).toHaveText("Operadora Exemplo");
    await page.getByRole("button", { name: "Compartilhar em #bd-operadoras" }).click();
    await expect(page.getByText("Compartilhado em #bd-operadoras.")).toBeVisible();

    await page.locator(".account-list article.card a", { hasText: "Estaleiro Exemplo" }).click();
    await expect(page.locator("article.card h2").first()).toHaveText("Estaleiro Exemplo");
    await expect(page.getByText("Compartilhado em #bd-operadoras.")).toHaveCount(0);

    await page.goBack({ waitUntil: "networkidle" });
    await expect(page.locator("article.card h2").first()).toHaveText("Operadora Exemplo");
    await expect(page.getByText("Compartilhado em #bd-operadoras.")).toHaveCount(0);

    await page.goForward({ waitUntil: "networkidle" });
    await expect(page.locator("article.card h2").first()).toHaveText("Estaleiro Exemplo");
    expect(errors).toEqual([]);
  });

  test(`endereço inexistente mostra página de erro em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const response = await page.goto("/endereco-que-nao-existe", {
      waitUntil: "networkidle",
    });
    expect(response?.status()).toBe(404);
    await expect(page.getByText(/404/)).toBeVisible();
    await expect(page.getByText("Dashboard · Etapa 1")).toHaveCount(0);
  });

  test(`conta que não existe não mostra detalhe de outra em ${width}px`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/radar?conta=conta-que-nao-existe", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: "Compartilhar em #bd-operadoras" })).toHaveCount(0);
    await expect(page.locator(".account-list article.card")).toHaveCount(2);
    expect(errors).toEqual([]);
  });
}
