import { expect, test, type Page } from "@playwright/test";

const ROUTES = ["/", "/radar", "/rfq", "/tradutor", "/pipeline", "/conhecimento", "/workspace"];
const WIDTHS = [1280, 390];

async function visit(page: Page, route: string, width: number) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.goto(route, { waitUntil: "networkidle" });
  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow, `${route} em ${width}px sem conteúdo mais largo que a tela`).toBeLessThanOrEqual(1);
  expect(errors, `${route} em ${width}px sem erro de página, console ou HTTP`).toEqual([]);
}

for (const width of WIDTHS) {
  test(`7 telas em ${width}px`, async ({ page }) => {
    for (const route of ROUTES) await visit(page, route, width);
  });

  test(`7 telas em ${width}px com localStorage bloqueado`, async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("bloqueado", "SecurityError");
        },
      });
    });
    for (const route of ROUTES) await visit(page, route, width);
  });

  test(`7 telas em ${width}px com relógio em 10/01/2027`, async ({ page }) => {
    await page.clock.install({ time: new Date("2027-01-10T12:00:00-03:00") });
    for (const route of ROUTES) await visit(page, route, width);
    await page.goto("/rfq", { waitUntil: "networkidle" });
    await expect(page.getByText(/EXEMPLO REAL ENCERRADO/)).toBeVisible();
  });
}

test("gravação que falha não mostra salvo nem cria registro", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("quota", "QuotaExceededError");
    };
  });
  await page.goto("/pipeline");
  await page.getByLabel(/Título/).fill("Oportunidade sem gravação");
  await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
  await expect(page.getByText("Não foi possível gravar neste navegador. Nada foi confirmado como salvo.")).toBeVisible();
  await expect(page.locator("article.card strong", { hasText: "Oportunidade sem gravação" })).toHaveCount(0);
  await expect(page.getByLabel(/Título/)).toHaveValue("Oportunidade sem gravação");
});

test("dois cliques criam um registro só", async ({ page }) => {
  await page.goto("/pipeline");
  await page.getByLabel(/Título/).fill("Oportunidade clique duplo");
  await page.getByRole("button", { name: "Adicionar ao Pipeline" }).dblclick();
  await expect(page.locator("article.card strong", { hasText: "Oportunidade clique duplo" })).toHaveCount(1);
});

for (const width of WIDTHS) {
  test(`atalho RFQ para Pipeline em ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    // RFQ salva com acento, &, % e # leva conta e título sem inventar valor.
    await page.goto("/rfq", { waitUntil: "networkidle" });
    await page.getByLabel("Conta", { exact: true }).fill("Petróleo & Gás 100%");
    await page.getByLabel("Título da RFQ").fill("Rede #1 antiderrapante");
    await page.getByRole("button", { name: "Salvar RFQ" }).click();
    await page.getByRole("link", { name: "Levar ao Pipeline" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("Petróleo & Gás 100%");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Rede #1 antiderrapante");
    await expect(page.getByLabel(/Valor/)).toHaveValue("");
    await expect(page.getByLabel(/Probabilidade/)).toHaveValue("");
    await expect(page.getByLabel(/Proposta exclusiva/)).not.toBeChecked();

    // Apagar o título é respeitado; recarregar o link preenche de novo, sem erro.
    await page.getByLabel("Título", { exact: true }).fill("");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("");
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Rede #1 antiderrapante");

    // Salvar limpa o formulário; preencher igual avisa duplicada e ainda salva.
    await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
    await expect(page.locator("article.card strong", { hasText: "Rede #1 antiderrapante" })).toHaveCount(1);
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("");
    await page.getByLabel("Conta", { exact: true }).fill("petroleo & gas 100%");
    await page.getByLabel("Título", { exact: true }).fill("rede #1 antiderrapante");
    await expect(page.getByText("Já existe uma oportunidade com esta conta e este título.")).toBeVisible();
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
    await expect(page.locator("article.card strong", { hasText: "Rede #1 antiderrapante" })).toHaveCount(2);

    // RFQ sem conta chega com Conta vazia.
    await page.goto("/rfq", { waitUntil: "networkidle" });
    await page.getByLabel("Título da RFQ").fill("Iluminação sem conta");
    await page.getByRole("button", { name: "Salvar RFQ" }).click();
    await page.locator("article.card", { hasText: "Iluminação sem conta" })
      .getByRole("link", { name: "Levar ao Pipeline" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Iluminação sem conta");

    // Exclusiva com título: um botão só, junto da regra dura, marcação ligada.
    await page.goto("/rfq", { waitUntil: "networkidle" });
    await page.getByLabel("Conta", { exact: true }).fill("MODEC");
    await page.getByLabel("Título da RFQ").fill("Rede exclusiva de helideque");
    await page.getByLabel(/Proposta exclusiva/).check();
    const regraDura = page.locator("p.ok", { hasText: "Regra dura aplicada" });
    await expect(regraDura).toBeVisible();
    await expect(regraDura.getByRole("link", { name: "Levar ao Pipeline" })).toHaveCount(1);
    await regraDura.getByRole("link", { name: "Levar ao Pipeline" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("MODEC");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Rede exclusiva de helideque");
    await expect(page.getByLabel(/Proposta exclusiva/)).toBeChecked();

    // Exclusiva sem título: botão aparece e leva título vazio.
    await page.goto("/rfq", { waitUntil: "networkidle" });
    await page.getByLabel("Conta", { exact: true }).fill("MODEC");
    await page.getByLabel(/Proposta exclusiva/).check();
    await page.locator("p.ok", { hasText: "Regra dura aplicada" })
      .getByRole("link", { name: "Levar ao Pipeline" }).click();
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("");
    await expect(page.getByLabel(/Proposta exclusiva/)).toBeChecked();
    await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
    await expect(page.getByText("Informe o título da oportunidade.")).toBeVisible();

    // Link antigo só com conta continua funcionando.
    await page.goto("/pipeline?conta=PRIO");
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("PRIO");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("");

    expect(errors, `atalho em ${width}px sem erro de página ou console`).toEqual([]);
  });
}
