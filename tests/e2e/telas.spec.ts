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
    await page.goto("/rfq");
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
