import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, tokens } from "./tokens";

/**
 * Backup compartilhado na tela, desktop e celular: administrador exporta,
 * restaura com conferência e vê a marca de restaurado; quem não é
 * administrador não vê a seção; arquivo antigo é recusado com aviso.
 */

const WIDTHS = [1280, 390];

for (const width of WIDTHS) {
  test.describe(`backup compartilhado em ${width}px`, () => {
    test.beforeEach(async ({ page, request }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await cadastrarEquipe(request);
    });

    test("administrador exporta, restaura com conferência e vê a marca", async ({
      page,
      request,
    }) => {
      const texto = `Mensagem para backup ${width} ${randomUUID()}`;
      const criada = await request.post("/api/workspace", {
        headers: {
          "cf-access-jwt-assertion": tokens().comercial,
          origin: "http://127.0.0.1:3100",
        },
        data: {
          chaveEnvio: randomUUID(), canal: "#geral-virtusolis",
          tipo: "mensagem", texto,
        },
      });
      expect(criada.ok()).toBeTruthy();

      await entrarComo(page, tokens().admin);
      await page.goto("/backup");
      await expect(page.getByText(/contém dados da empresa/)).toBeVisible();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Exportar backup compartilhado" }).click(),
      ]);
      const arquivo = JSON.parse(
        readFileSync((await download.path()) as string).toString(),
      );
      expect(arquivo.versao).toBe(4);
      expect(
        arquivo.dados.workspace.some(
          (item: { texto: string }) => item.texto === texto,
        ),
      ).toBe(true);
      expect(JSON.stringify(arquivo)).not.toContain("@exemplo.test");
      await expect(page.getByText(/Backup compartilhado gerado/)).toBeVisible();

      // Restaurar item novo do arquivo: conferência antes de gravar.
      const idRestaurado = `msg-restaurada-${width}-${randomUUID()}`;
      const textoRestaurado = `Restaurada do arquivo ${width}`;
      const arquivoRestaurar = {
        sistema: "virtusolis-ai-hub",
        versao: 2,
        exportadoEm: "2026-12-17T12:00:00.000Z",
        dados: {
          rfqs: [],
          oportunidades: [],
          workspace: [{
            id: idRestaurado, seq: 900_000 + width, canal: "#geral-virtusolis",
            tipo: "mensagem", origem: null, titulo: "", texto: textoRestaurado,
            versao: 1, criadoPor: `autor-ausente-e2e-${width}`,
            criadoEm: "2026-12-01T10:00:00.000Z",
            atualizadoPor: `autor-ausente-e2e-${width}`,
            atualizadoEm: "2026-12-01T10:00:00.000Z",
            apagadoPor: null, apagadoEm: null,
            restauradoPor: null, restauradoEm: null,
          }],
          autores: [{ id: `autor-ausente-e2e-${width}`, nome: `Autor Ausente E2E ${width}` }],
        },
      };
      await page.locator('input[type="file"]').setInputFiles({
        name: "virtusolis-backup.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(arquivoRestaurar)),
      });
      await expect(page.getByText("Conferência da restauração")).toBeVisible();
      await expect(page.getByText(/Workspace: 1 no arquivo · 1 novos/)).toBeVisible();
      await expect(page.getByText(/Cotações: 0 no arquivo/)).toBeVisible();
      await expect(page.getByText(/Histórico de cotações: 0 no arquivo/)).toBeVisible();
      await expect(page.getByText(/Estimativa de linhas gravadas/)).toBeVisible();
      await page.getByRole("button", { name: "Confirmar restauração" }).click();
      await expect(page.getByText(/Restauração concluída/)).toBeVisible();

      await page.goto("/workspace");
      await expect(page.getByText(textoRestaurado)).toBeVisible();
      await expect(page.getByText(`Autor Ausente E2E ${width}`)).toBeVisible();
      await expect(
        page
          .locator("article.msg")
          .filter({ hasText: textoRestaurado })
          .getByText(/restaurado de backup por/),
      ).toBeVisible();

      // Vincular o autor restaurado à pessoa atual na tela de Pessoas:
      // o item antigo passa a mostrar o nome atual.
      await page.goto("/pessoas");
      await expect(page.getByText("Autores de backup restaurado")).toBeVisible();
      await page
        .getByLabel(`Pessoa atual de Autor Ausente E2E ${width}`)
        .selectOption({ label: "Pessoa comercial (comercial@exemplo.test)" });
      await page
        .getByRole("button", { name: `Vincular Autor Ausente E2E ${width}` })
        .click();
      await expect(
        page.getByText(/Vinculado a Pessoa comercial/),
      ).toBeVisible();
      await page.goto("/workspace");
      await expect(
        page
          .locator("article.msg")
          .filter({ hasText: textoRestaurado })
          .getByText("Pessoa comercial", { exact: true }),
      ).toBeVisible();
      await page.goto("/pessoas");
      await page
        .getByRole("button", { name: `Desfazer vínculo de Autor Ausente E2E ${width}` })
        .click();
      await expect(
        page.getByRole("button", { name: `Vincular Autor Ausente E2E ${width}` }),
      ).toBeVisible();
    });

    test("arquivo antigo é recusado e não-administrador não vê a seção", async ({
      page,
    }) => {
      await entrarComo(page, tokens().admin);
      await page.goto("/backup");
      await page.locator('input[type="file"]').setInputFiles({
        name: "virtusolis-backup-antigo.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify({
          sistema: "virtusolis-ai-hub", versao: 1,
          dados: { "workspace-messages": [], "workspace-cards": [] },
        })),
      });
      await expect(page.getByText(/arquivo antigo do navegador/)).toBeVisible();
      await expect(page.getByText("Conferência da restauração")).toHaveCount(0);

      await entrarComo(page, tokens().comercial);
      await page.goto("/backup");
      await expect(
        page.getByRole("button", { name: "Exportar backup compartilhado" }),
      ).toHaveCount(0);
      await expect(page.locator('input[type="file"]')).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Exportar backup antigo do navegador" }),
      ).toBeVisible();
    });
  });
}
