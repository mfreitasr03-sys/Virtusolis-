import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/**
 * Identidade no navegador sobre os arquivos de publicação servidos pelo
 * wrangler, com D1 local e token assinado pela chave gerada na hora
 * (scripts/servidor-e2e.mjs). Nomes e e-mails fictícios.
 */
// Lido dentro do teste, não na coleta: o arquivo é gerado pelo servidor
// de e2e ao subir, depois que o Playwright já coletou os testes.
function tokens() {
  return JSON.parse(readFileSync("tests/e2e/.identidade-e2e.json", "utf8")) as {
    admin: string;
    semCadastro: string;
  };
}

for (const width of [1280, 390]) {
  test(`administrador conectado cadastra, troca papel e desativa em ${width}px`, async ({
    browser,
  }) => {
    const contexto = await browser.newContext({
      baseURL: "http://127.0.0.1:3100",
      viewport: { width, height: width === 390 ? 844 : 900 },
      extraHTTPHeaders: { "cf-access-jwt-assertion": tokens().admin },
    });
    const page = await contexto.newPage();
    await page.goto("/");
    await expect(page.getByText(/Conectado:/)).toBeVisible();
    await page.getByRole("link", { name: "Pessoas e papéis" }).click();
    await expect(page.getByRole("heading", { name: /Pessoas/ })).toBeVisible();

    const email = `comercial-${width}@exemplo.test`;
    await page.getByLabel("Nome", { exact: true }).fill("Comercial Exemplo");
    await page.getByLabel("E-mail do login").fill(email);
    await page.getByRole("button", { name: "Cadastrar" }).click();
    await expect(page.getByText("Pessoa cadastrada.")).toBeVisible();
    await expect(page.getByLabel("E-mail de Comercial Exemplo")).toHaveValue(email);

    await page.getByLabel("Papel de Comercial Exemplo").selectOption("estagiaria");
    await page.getByRole("button", { name: "Salvar Comercial Exemplo" }).click();
    await expect(page.getByText("Alteração salva.")).toBeVisible();

    await page.getByRole("button", { name: "Desativar Comercial Exemplo" }).click();
    await expect(page.getByText("Comercial Exemplo (desativada)")).toBeVisible();
    await contexto.close();
  });

  test(`login sem cadastro vê só o aviso em ${width}px`, async ({ browser }) => {
    const contexto = await browser.newContext({
      baseURL: "http://127.0.0.1:3100",
      viewport: { width, height: width === 390 ? 844 : 900 },
      extraHTTPHeaders: { "cf-access-jwt-assertion": tokens().semCadastro },
    });
    const page = await contexto.newPage();
    await page.goto("/");
    await expect(page.getByText(/ainda não está cadastrado/)).toBeVisible();
    await expect(page.getByRole("link", { name: "BD Radar" })).toHaveCount(0);
    await contexto.close();
  });

  test(`API fora do ar avisa e mantém as telas em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.route("**/api/eu", (rota) => rota.abort());
    await page.goto("/");
    await expect(page.getByText(/API fora do ar/)).toBeVisible();
    await expect(page.getByRole("link", { name: "BD Radar" })).toBeVisible();
  });
}
