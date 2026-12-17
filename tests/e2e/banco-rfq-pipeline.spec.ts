import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, limparItens, tokens } from "./tokens";

const WIDTHS = [1280, 390];

test.beforeEach(async ({ request }) => {
  await cadastrarEquipe(request);
  await limparItens(request);
});

for (const width of WIDTHS) {
  test.describe(`RFQs e Pipeline compartilhados em ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    });

    test("duas pessoas veem a mesma RFQ; conflito mostra a atual e reaplica o digitado", async ({ page, browser }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/rfq", { waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill("PRIO");
      await page.getByLabel("Título da RFQ").fill(`Iluminação compartilhada ${width}`);
      await page.getByLabel(/Texto da RFQ/).fill("luminária de área classificada");
      await page.getByRole("button", { name: "Salvar RFQ" }).click();
      await expect(page.getByText(/RFQ salva e compartilhada com a equipe/)).toBeVisible();
      const card = page.locator("article.card", { hasText: `Iluminação compartilhada ${width}` });
      await expect(card).toContainText("criado por Pessoa comercial");

      // Comercial abre para editar; diretora, em outro navegador, salva antes.
      await card.getByRole("button", { name: "Editar" }).click();
      await expect(page.getByLabel(/Texto da RFQ/)).toHaveValue("luminária de área classificada");
      const outro = await browser.newContext();
      const paginaDiretora = await outro.newPage();
      await paginaDiretora.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await entrarComo(paginaDiretora, tokens().diretora);
      await paginaDiretora.goto("/rfq", { waitUntil: "networkidle" });
      await paginaDiretora
        .locator("article.card", { hasText: `Iluminação compartilhada ${width}` })
        .getByRole("button", { name: "Editar" })
        .click();
      await expect(paginaDiretora.getByLabel("Título da RFQ")).toHaveValue(
        `Iluminação compartilhada ${width}`,
      );
      await paginaDiretora.getByLabel("Título da RFQ").fill(`Iluminação revisada pela diretora ${width}`);
      await paginaDiretora.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(paginaDiretora.getByText(/RFQ salva e compartilhada/)).toBeVisible();

      // Comercial muda só a referência e salva: conflito, nada sobrescrito.
      await page.getByLabel("Referência do processo").fill("7004/2027");
      await page.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(page.getByText(/Outra pessoa alterou este item/)).toBeVisible();
      await expect(
        page.locator("p.warn", { hasText: "Versão atual no servidor" }),
      ).toContainText(`Iluminação revisada pela diretora ${width}`);
      await expect(page.getByLabel("Referência do processo")).toHaveValue("7004/2027");

      await page.getByRole("button", { name: "Reaplicar minhas mudanças" }).click();
      await expect(page.getByLabel("Título da RFQ")).toHaveValue(`Iluminação revisada pela diretora ${width}`);
      await expect(page.getByLabel("Referência do processo")).toHaveValue("7004/2027");
      await page.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(page.getByText(/RFQ salva e compartilhada/)).toBeVisible();
      const final = page.locator("article.card", { hasText: `Iluminação revisada pela diretora ${width}` });
      await expect(final).toContainText("7004/2027");
      await expect(final).toContainText("alterado por Pessoa comercial");
      await outro.close();
    });

    test("apagar pede confirmação, some para todos e diretora recupera; estagiária não apaga", async ({ page, browser }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/pipeline", { waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill("PRIO");
      await page.getByLabel("Título", { exact: true }).fill(`Oportunidade compartilhada ${width}`);
      await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
      await expect(page.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();

      const outro = await browser.newContext();
      const paginaEstagiaria = await outro.newPage();
      await entrarComo(paginaEstagiaria, tokens().estagiaria);
      await paginaEstagiaria.goto("/pipeline", { waitUntil: "networkidle" });
      const cardEstagiaria = paginaEstagiaria.locator("article.card", {
        hasText: `Oportunidade compartilhada ${width}`,
      });
      await expect(cardEstagiaria).toBeVisible();
      await expect(cardEstagiaria.getByRole("button", { name: "Apagar" })).toHaveCount(0);

      const card = page.locator("article.card", { hasText: `Oportunidade compartilhada ${width}` });
      await card.getByRole("button", { name: "Apagar" }).click();
      await expect(page.getByText("Apagar esta oportunidade para toda a equipe?")).toBeVisible();
      await card.getByRole("button", { name: "Confirmar apagar" }).click();
      await expect(page.getByText(/Oportunidade apagada/)).toBeVisible();
      await expect(page.locator("article.card strong", { hasText: `Oportunidade compartilhada ${width}` })).toHaveCount(0);

      const paginaDiretora = await outro.newPage();
      await entrarComo(paginaDiretora, tokens().diretora);
      await paginaDiretora.goto("/pipeline", { waitUntil: "networkidle" });
      await expect(paginaDiretora.getByText("Oportunidades apagadas")).toBeVisible();
      const apagada = paginaDiretora
        .locator("article.card", { hasText: "apagada por Pessoa comercial" })
        .first();
      await expect(apagada).toContainText("apagada por Pessoa comercial");
      await apagada.getByRole("button", { name: "Recuperar" }).click();
      await expect(paginaDiretora.getByText("Oportunidade recuperada.")).toBeVisible();
      await expect(
        paginaDiretora.locator("article.card strong", { hasText: `Oportunidade compartilhada ${width}` }),
      ).toBeVisible();
      await outro.close();
    });

    test("margem só aparece para quem tem permissão do servidor", async ({ page }) => {
      await entrarComo(page, tokens().processos);
      await page.goto("/rfq", { waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill("PRIO");
      await expect(page.getByText(/Modalidade:/)).toBeVisible();
      await expect(page.getByText(/Estratégia de margem:/)).toHaveCount(0);

      await entrarComo(page, tokens().comercial);
      await page.reload({ waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill("PRIO");
      await expect(page.getByText(/Estratégia de margem:/)).toBeVisible();
    });

    test("API caindo no meio mantém o digitado; Atualizar não apaga o formulário", async ({ page, browser }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/pipeline", { waitUntil: "networkidle" });
      await page.getByLabel("Título", { exact: true }).fill("Digitando sem perder");

      // Outra pessoa cria; Atualizar traz a nova sem apagar o digitado.
      const outro = await browser.newContext();
      const paginaDiretora = await outro.newPage();
      await entrarComo(paginaDiretora, tokens().diretora);
      await paginaDiretora.goto("/pipeline", { waitUntil: "networkidle" });
      await paginaDiretora.getByLabel("Título", { exact: true }).fill("Criada pela diretora");
      await paginaDiretora.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
      await expect(paginaDiretora.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();
      await page.getByRole("button", { name: "Atualizar" }).click();
      await expect(page.locator("article.card strong", { hasText: "Criada pela diretora" })).toBeVisible();
      await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Digitando sem perder");
      await outro.close();

      // API cai no envio: aviso claro, digitado mantido, nada no navegador.
      await page.route("**/api/oportunidades", (route) =>
        route.request().method() === "POST" ? route.abort() : route.continue(),
      );
      await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
      await expect(page.getByText(/API fora do ar.*Nada foi salvo neste navegador/)).toBeVisible();
      await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Digitando sem perder");
      await expect(page.locator("article.card strong", { hasText: "Digitando sem perder" })).toHaveCount(0);
    });
  });
}
