import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

test.use({ timezoneId: "America/Sao_Paulo" });

const WIDTHS = [1280, 390];

const RFQ = {
  id: "rfq-exemplo", accountName: "Conta Fictícia", title: "Rede de exemplo",
  processRef: "123", deadline: "04/01/2027", text: "texto de exemplo",
  products: ["Frictape"], createdAt: "2026-12-16T12:00:00.000Z",
};
const OPP = {
  id: "opp-exemplo", accountName: "Conta Fictícia", title: "Oportunidade de exemplo",
  stage: "proposta", valueBrl: null, probability: 0.5, exclusiveFrictape: false,
};
const MSG = {
  id: "msg-exemplo", channel: "#geral-virtusolis", author: "Marlon",
  text: "Mensagem de exemplo", createdAt: "2026-12-16T12:00:00.000Z",
};
const CARD = {
  id: "card-exemplo", channel: "#bd-operadoras", title: "Conta: Exemplo",
  body: "Corpo de exemplo", createdAt: "2026-12-16T12:00:00.000Z",
};

function backupBuffer(overrides: Record<string, unknown> = {}) {
  return Buffer.from(JSON.stringify({
    sistema: "virtusolis-ai-hub",
    versao: 1,
    exportadoEm: "2026-12-16T12:00:00.000Z",
    dados: {
      "rfqs-manuais": [RFQ],
      pipeline: [OPP],
      "workspace-messages": [MSG],
      "workspace-cards": [CARD],
    },
    ausentes: [],
    ...overrides,
  }));
}

async function seed(page: Page, entries: Record<string, string>) {
  await page.goto("/");
  await page.evaluate((data) => {
    for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
  }, entries);
  await page.reload({ waitUntil: "networkidle" });
}

function seedAll(page: Page) {
  return seed(page, {
    "virtusolis:rfqs-manuais": JSON.stringify([RFQ]),
    "virtusolis:pipeline": JSON.stringify([OPP]),
    "virtusolis:workspace-messages": JSON.stringify([MSG]),
    "virtusolis:workspace-cards": JSON.stringify([CARD]),
  });
}

async function chooseBackup(page: Page, buffer: Buffer, name = "virtusolis-backup-2026-12-16.json") {
  await page.locator('input[type="file"]').setInputFiles({
    name, mimeType: "application/json", buffer,
  });
}

for (const width of WIDTHS) {
  test.describe(`backup em ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    });

    test("exportar, limpar, restaurar e conferir tudo igual nas telas", async ({ page }) => {
      await seedAll(page);
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Exportar backup" }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^virtusolis-backup-\d{4}-\d{2}-\d{2}\.json$/);
      const path = await download.path();
      const content = readFileSync(path as string);
      const parsed = JSON.parse(content.toString());
      expect(parsed.versao).toBe(1);
      expect(parsed.dados.pipeline).toEqual([OPP]);

      await page.evaluate(() => localStorage.clear());
      await chooseBackup(page, content);
      await expect(page.getByText(/Oportunidades do Pipeline: 1 no arquivo · substitui 0 atuais/)).toBeVisible();
      await page.getByRole("button", { name: "Confirmar restauração" }).click();
      await expect(page.getByText(/Backup restaurado/)).toBeVisible();

      await page.goto("/rfq");
      await expect(page.locator("article.card strong", { hasText: "Rede de exemplo" })).toBeVisible();
      await page.goto("/pipeline");
      await expect(page.locator("article.card strong", { hasText: "Oportunidade de exemplo" })).toBeVisible();
      await page.goto("/workspace");
      await expect(page.locator("article.msg", { hasText: "Mensagem de exemplo" })).toBeVisible();
      await page.getByRole("button", { name: "#bd-operadoras" }).click();
      await expect(page.locator("article.card strong", { hasText: "Conta: Exemplo" })).toBeVisible();
    });

    test("cancelar não muda nada e o mesmo arquivo pode ser escolhido duas vezes", async ({ page }) => {
      await seed(page, { "virtusolis:pipeline": JSON.stringify([{ ...OPP, id: "opp-atual", title: "Atual" }]) });
      await chooseBackup(page, backupBuffer());
      await expect(page.getByText(/Confira antes de restaurar/)).toBeVisible();
      await page.getByRole("button", { name: "Cancelar" }).click();
      await expect(page.getByText("Restauração cancelada. Nada foi alterado.")).toBeVisible();
      await chooseBackup(page, backupBuffer());
      await expect(page.getByText(/Confira antes de restaurar/)).toBeVisible();
      await page.getByRole("button", { name: "Confirmar restauração" }).click();
      await expect(page.getByText(/Backup restaurado/)).toBeVisible();
      await page.goto("/pipeline");
      await expect(page.locator("article.card strong", { hasText: "Oportunidade de exemplo" })).toBeVisible();
      await expect(page.locator("article.card strong", { hasText: "Atual" })).toHaveCount(0);
    });

    test("JSON quebrado, outro sistema, versão desconhecida e registro inválido não mudam nada", async ({ page }) => {
      const current = JSON.stringify([OPP]);
      await seed(page, { "virtusolis:pipeline": current });
      const cases: [Buffer, RegExp][] = [
        [Buffer.from("{quebrado"), /não é um JSON válido/],
        [backupBuffer({ sistema: "outro-sistema" }), /outro sistema/],
        [backupBuffer({ versao: 99 }), /Versão de backup desconhecida/],
        [backupBuffer({
          dados: {
            "rfqs-manuais": [], "workspace-messages": [], "workspace-cards": [],
            pipeline: [{ ...OPP, stage: "etapa-inventada" }],
          },
        }), /Registro inválido em Oportunidades do Pipeline, posição 1/],
      ];
      for (const [buffer, notice] of cases) {
        await chooseBackup(page, buffer);
        await expect(page.getByText(notice)).toBeVisible();
        const raw = await page.evaluate(() => localStorage.getItem("virtusolis:pipeline"));
        expect(raw).toBe(current);
      }
    });

    test("falha na segunda gravação volta ao estado anterior", async ({ page }) => {
      await page.addInitScript(() => {
        const original = Storage.prototype.setItem;
        let writes = 0;
        Storage.prototype.setItem = function (key: string, value: string) {
          const armed = (window as unknown as { __armFail?: boolean }).__armFail;
          if (armed && key.startsWith("virtusolis:")) {
            writes += 1;
            if (writes === 2) throw new DOMException("quota", "QuotaExceededError");
          }
          return original.call(this, key, value);
        };
      });
      await seedAll(page);
      await chooseBackup(page, backupBuffer({
        dados: {
          "rfqs-manuais": [], pipeline: [], "workspace-messages": [], "workspace-cards": [],
        },
      }));
      await expect(page.getByText(/Confira antes de restaurar/)).toBeVisible();
      await page.evaluate(() => {
        (window as unknown as { __armFail?: boolean }).__armFail = true;
      });
      await page.getByRole("button", { name: "Confirmar restauração" }).click();
      await expect(page.getByText(/Os dados anteriores foram mantidos/)).toBeVisible();
      await page.goto("/pipeline");
      await expect(page.locator("article.card strong", { hasText: "Oportunidade de exemplo" })).toBeVisible();
      await page.goto("/rfq");
      await expect(page.locator("article.card strong", { hasText: "Rede de exemplo" })).toBeVisible();
    });

    test("corrompido ao exportar fica fora e restaurar não toca nele; corrompido atual mostra ilegível", async ({ page }) => {
      await seed(page, {
        "virtusolis:rfqs-manuais": "{quebrado",
        "virtusolis:pipeline": JSON.stringify([OPP]),
      });
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Exportar backup" }).click(),
      ]);
      await expect(page.getByText(/Ficaram de fora por estarem ilegíveis.*RFQs manuais/)).toBeVisible();
      const content = readFileSync((await download.path()) as string);
      expect(JSON.parse(content.toString()).ausentes).toEqual(["rfqs-manuais"]);

      await page.evaluate(() => {
        localStorage.setItem("virtusolis:pipeline", "{quebrado-tambem");
      });
      await chooseBackup(page, content);
      await expect(page.getByText(/RFQs manuais: não veio no arquivo.*não será alterado/)).toBeVisible();
      await expect(page.getByText(/Oportunidades do Pipeline: 1 no arquivo · dado atual ilegível/)).toBeVisible();
      await page.getByRole("button", { name: "Confirmar restauração" }).click();
      await expect(page.getByText(/Backup restaurado/)).toBeVisible();
      const rfqsRaw = await page.evaluate(() => localStorage.getItem("virtusolis:rfqs-manuais"));
      expect(rfqsRaw).toBe("{quebrado");
      await page.goto("/pipeline");
      await expect(page.locator("article.card strong", { hasText: "Oportunidade de exemplo" })).toBeVisible();
    });

    test("localStorage bloqueado avisa sem gerar arquivo; nada salvo também não gera", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("button", { name: "Exportar backup" }).click();
      await expect(page.getByText("Não há dados para exportar.")).toBeVisible();

      await page.addInitScript(() => {
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("bloqueado", "SecurityError");
          },
        });
      });
      await page.reload({ waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Exportar backup" }).click();
      await expect(page.getByText(/acesso bloqueado.*Nenhum arquivo foi gerado/)).toBeVisible();
      await chooseBackup(page, backupBuffer());
      await expect(page.getByText(/acesso bloqueado.*Nada foi alterado/)).toBeVisible();
    });

    test("data do arquivo às 22h de Brasília é a data local", async ({ page }) => {
      await page.clock.install({ time: new Date("2026-12-16T22:00:00-03:00") });
      await seed(page, { "virtusolis:pipeline": JSON.stringify([OPP]) });
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Exportar backup" }).click(),
      ]);
      expect(download.suggestedFilename()).toBe("virtusolis-backup-2026-12-16.json");
    });

    test("dado alterado em outra aba entre a prévia e a confirmação pede nova conferência", async ({ page, context }) => {
      await seed(page, { "virtusolis:pipeline": JSON.stringify([OPP]) });
      await chooseBackup(page, backupBuffer());
      await expect(page.getByText(/Oportunidades do Pipeline: 1 no arquivo · substitui 1 atuais/)).toBeVisible();

      const otherTab = await context.newPage();
      await otherTab.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await otherTab.goto("/");
      const newer = JSON.stringify([
        { ...OPP, id: "opp-aba-1", title: "Editada na outra aba" },
        { ...OPP, id: "opp-aba-2", title: "Segunda da outra aba" },
      ]);
      await otherTab.evaluate((raw) => localStorage.setItem("virtusolis:pipeline", raw), newer);

      await page.getByRole("button", { name: "Confirmar restauração" }).click();
      await expect(
        page.getByText("Os dados mudaram desde a conferência. Confira de novo."),
      ).toBeVisible();
      await expect(page.getByText(/Oportunidades do Pipeline: 1 no arquivo · substitui 2 atuais/)).toBeVisible();
      const raw = await page.evaluate(() => localStorage.getItem("virtusolis:pipeline"));
      expect(raw).toBe(newer);

      await page.getByRole("button", { name: "Confirmar restauração" }).click();
      await expect(page.getByText(/Backup restaurado/)).toBeVisible();
      await otherTab.close();
    });

    test("exportar sem conteúdo não gera arquivo, nem só com tipo corrompido", async ({ page }) => {
      await seed(page, {
        "virtusolis:rfqs-manuais": "[]",
        "virtusolis:pipeline": "[]",
        "virtusolis:workspace-messages": "[]",
        "virtusolis:workspace-cards": "[]",
      });
      await page.getByRole("button", { name: "Exportar backup" }).click();
      await expect(page.getByText("Não há dados para exportar.")).toBeVisible();

      await page.evaluate(() => localStorage.setItem("virtusolis:rfqs-manuais", "{quebrado"));
      await page.reload({ waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Exportar backup" }).click();
      await expect(page.getByText(/ilegíveis neste navegador: RFQs manuais.*Nenhum arquivo foi gerado/)).toBeVisible();
    });

    test("falha ao ler o arquivo escolhido avisa e não altera nada", async ({ page }) => {
      await page.addInitScript(() => {
        File.prototype.text = () => Promise.reject(new Error("leitura falhou"));
      });
      const current = JSON.stringify([OPP]);
      await seed(page, { "virtusolis:pipeline": current });
      await chooseBackup(page, backupBuffer());
      await expect(
        page.getByText("Não foi possível ler o arquivo. Nada foi alterado."),
      ).toBeVisible();
      const raw = await page.evaluate(() => localStorage.getItem("virtusolis:pipeline"));
      expect(raw).toBe(current);
    });

    test("mensagem do Workspace é mantida quando a gravação falha", async ({ page }) => {
      await page.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException("quota", "QuotaExceededError");
        };
      });
      await page.goto("/workspace");
      await page.getByLabel(/Mensagem em/).fill("Mensagem que não gravou");
      await page.getByRole("button", { name: "Enviar no canal" }).click();
      await expect(
        page.getByText("Não foi possível gravar neste navegador. A mensagem não foi enviada."),
      ).toBeVisible();
      await expect(page.getByLabel(/Mensagem em/)).toHaveValue("Mensagem que não gravou");
      await expect(page.locator("article.msg", { hasText: "Mensagem que não gravou" })).toHaveCount(0);
    });
  });
}
