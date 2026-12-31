import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { cadastrarEquipe, entrarComo, tokens } from "./tokens";

test.use({ timezoneId: "America/Sao_Paulo" });

const WIDTHS = [1280, 390];
const MSG = {
  id: "msg-exemplo", channel: "#geral-virtusolis", author: "Marlon",
  text: "Mensagem antiga de exemplo", createdAt: "2026-12-16T12:00:00.000Z",
};
const CARD = {
  id: "card-exemplo", channel: "#bd-operadoras", title: "Conta: Exemplo",
  body: "Corpo antigo de exemplo", createdAt: "2026-12-16T12:00:00.000Z",
};

async function seed(page: Page, entries: Record<string, string>) {
  await page.goto("/backup");
  await page.evaluate((data) => {
    for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
  }, entries);
  await page.reload({ waitUntil: "networkidle" });
}

for (const width of WIDTHS) {
  test.describe(`backup antigo em ${width}px`, () => {
    test.beforeEach(async ({ page, request }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await cadastrarEquipe(request);
      await entrarComo(page, tokens().comercial);
    });

    test("exporta dados antigos do navegador e sem ser administrador não mostra backup compartilhado", async ({ page }) => {
      await seed(page, {
        "virtusolis:rfqs-manuais": JSON.stringify([{ id: "rfq-antiga" }]),
        "virtusolis:pipeline": JSON.stringify([{ id: "opp-antiga" }]),
        "virtusolis:workspace-messages": JSON.stringify([MSG]),
        "virtusolis:workspace-cards": JSON.stringify([CARD]),
      });
      await expect(page.getByText(/continuam só exportáveis/)).toBeVisible();
      await expect(page.getByText(/não entra na restauração compartilhada/)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Exportar backup compartilhado" }),
      ).toHaveCount(0);
      await expect(page.locator('input[type="file"]')).toHaveCount(0);

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Exportar backup antigo do navegador" }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^virtusolis-backup-\d{4}-\d{2}-\d{2}\.json$/);
      const parsed = JSON.parse(readFileSync((await download.path()) as string).toString());
      expect(parsed.versao).toBe(1);
      expect(parsed.dados["workspace-messages"]).toEqual([MSG]);
      expect(parsed.dados["workspace-cards"]).toEqual([CARD]);
      expect(parsed.dados).not.toHaveProperty("rfqs-manuais");
      expect(parsed.dados).not.toHaveProperty("pipeline");
      // Exportar não apaga os dados antigos.
      const raw = await page.evaluate(() => localStorage.getItem("virtusolis:workspace-messages"));
      expect(raw).toBe(JSON.stringify([MSG]));
    });

    test("corrompido fica fora e registrado; resto exporta", async ({ page }) => {
      await seed(page, {
        "virtusolis:workspace-messages": "{quebrado",
        "virtusolis:workspace-cards": JSON.stringify([CARD]),
      });
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Exportar backup antigo do navegador" }).click(),
      ]);
      await expect(page.getByText(/Ficaram de fora por estarem ilegíveis.*Mensagens do Workspace/)).toBeVisible();
      const parsed = JSON.parse(readFileSync((await download.path()) as string).toString());
      expect(parsed.ausentes).toEqual(["workspace-messages"]);
      expect(parsed.dados["workspace-cards"]).toEqual([CARD]);
    });

    test("nada salvo, vazio, só corrompido e acesso bloqueado não geram arquivo", async ({ page }) => {
      await page.goto("/backup");
      await page.getByRole("button", { name: "Exportar backup antigo do navegador" }).click();
      await expect(page.getByText("Não há dados para exportar.")).toBeVisible();

      await seed(page, {
        "virtusolis:workspace-messages": "[]",
        "virtusolis:workspace-cards": "[]",
      });
      await page.getByRole("button", { name: "Exportar backup antigo do navegador" }).click();
      await expect(page.getByText("Não há dados para exportar.")).toBeVisible();

      await seed(page, { "virtusolis:workspace-messages": "{quebrado" });
      await page.getByRole("button", { name: "Exportar backup antigo do navegador" }).click();
      await expect(
        page.getByText(/ilegíveis neste navegador: Mensagens do Workspace.*Nenhum arquivo foi gerado/),
      ).toBeVisible();

      await page.addInitScript(() => {
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("bloqueado", "SecurityError");
          },
        });
      });
      await page.reload({ waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Exportar backup antigo do navegador" }).click();
      await expect(page.getByText(/acesso bloqueado.*Nenhum arquivo foi gerado/)).toBeVisible();
    });

    test("data do arquivo às 22h de Brasília é a data local", async ({ page }) => {
      await page.clock.install({ time: new Date("2026-12-16T22:00:00-03:00") });
      await seed(page, { "virtusolis:workspace-messages": JSON.stringify([MSG]) });
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Exportar backup antigo do navegador" }).click(),
      ]);
      expect(download.suggestedFilename()).toBe("virtusolis-backup-2026-12-16.json");
    });
  });
}
