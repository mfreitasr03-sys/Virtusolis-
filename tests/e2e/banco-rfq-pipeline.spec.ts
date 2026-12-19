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
      await paginaDiretora.getByLabel(/Texto da RFQ/).fill("texto revisado pela diretora com luminária");
      await paginaDiretora.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(paginaDiretora.getByText(/RFQ salva e compartilhada/)).toBeVisible();

      // Comercial muda só a referência e salva: conflito, nada sobrescrito.
      await page.getByLabel("Referência do processo").fill("7004/2027");
      await page.getByLabel(/Texto da RFQ/).fill("meu texto com luminária");
      await page.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(page.getByText(/Outra pessoa alterou este item/)).toBeVisible();
      await expect(
        page.locator("p.warn", { hasText: "Versão atual no servidor" }),
      ).toContainText(`Iluminação revisada pela diretora ${width}`);
      const painelConflito = page.locator("div", { hasText: "Campos alterados pela outra pessoa" }).last();
      await expect(painelConflito).toContainText("Título");
      await expect(painelConflito).toContainText("Texto da RFQ");
      await expect(painelConflito).toContainText("texto revisado pela diretora");
      await expect(painelConflito).toContainText("meu texto com luminária");
      await expect(painelConflito).toContainText("você também mudou este campo");
      await expect(page.getByLabel("Referência do processo")).toHaveValue("7004/2027");

      await page.getByRole("button", { name: "Reaplicar minhas mudanças" }).click();
      await expect(page.getByLabel("Título da RFQ")).toHaveValue(`Iluminação revisada pela diretora ${width}`);
      await expect(page.getByLabel("Referência do processo")).toHaveValue("7004/2027");
      await expect(page.getByLabel(/Texto da RFQ/)).toHaveValue("meu texto com luminária");
      await expect(page.getByText(/você também mudou este campo/)).toBeVisible();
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

    test("resposta perdida e valor mudado: avisa e abre o item gravado em edição", async ({ page }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/pipeline", { waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill("PRIO");
      await page.getByLabel("Título", { exact: true }).fill(`Envio perdido ${width}`);
      await page.getByLabel(/Valor/).fill("100000");
      let primeira = true;
      await page.route("**/api/oportunidades", async (route) => {
        if (route.request().method() === "POST" && primeira) {
          primeira = false;
          await route.fetch();
          await route.abort();
          return;
        }
        await route.continue();
      });
      await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
      await expect(page.getByText(/API fora do ar/)).toBeVisible();
      await page.getByLabel(/Valor/).fill("150000");
      await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
      await expect(page.getByText(/primeiro envio já tinha sido gravado/)).toBeVisible();
      await expect(page.getByLabel(/Valor/)).toHaveValue("150000");
      await expect(page.getByRole("button", { name: "Salvar alterações" })).toBeVisible();
      await page.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(page.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();
      const card = page.locator("article.card", { hasText: `Envio perdido ${width}` });
      await expect(card).toHaveCount(1);
      await expect(card).toContainText("150.000");
    });

    test("conflito no Pipeline mostra todos os campos mudados e destaca o mesmo campo", async ({ page, browser }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/pipeline", { waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill("PRIO");
      await page.getByLabel("Título", { exact: true }).fill(`Conflito completo ${width}`);
      await page.getByLabel(/Valor/).fill("100000");
      await page.getByLabel(/Probabilidade/).fill("50");
      await page.getByLabel("Próxima ação").fill("ligar");
      await page.getByLabel("Data de follow-up").fill("2027-01-10");
      await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
      await expect(page.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();
      await page.locator("article.card", { hasText: `Conflito completo ${width}` })
        .getByRole("button", { name: "Editar" }).click();
      await expect(page.getByLabel(/Valor/)).toHaveValue("100000");

      const outro = await browser.newContext();
      const paginaDiretora = await outro.newPage();
      await paginaDiretora.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await entrarComo(paginaDiretora, tokens().diretora);
      await paginaDiretora.goto("/pipeline", { waitUntil: "networkidle" });
      await paginaDiretora.locator("article.card", { hasText: `Conflito completo ${width}` })
        .getByRole("button", { name: "Editar" }).click();
      await expect(paginaDiretora.getByLabel(/Valor/)).toHaveValue("100000");
      await paginaDiretora.getByLabel(/Valor/).fill("200000");
      await paginaDiretora.getByLabel(/Probabilidade/).fill("80");
      await paginaDiretora.getByLabel("Próxima ação").fill("enviar proposta");
      await paginaDiretora.getByLabel("Data de follow-up").fill("2027-02-15");
      await paginaDiretora.getByLabel(/Proposta exclusiva/).check();
      await paginaDiretora.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(paginaDiretora.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();
      await outro.close();

      await page.getByLabel(/Valor/).fill("150000");
      await page.getByRole("button", { name: "Salvar alterações" }).click();
      const painel = page.locator("div", { hasText: "Campos alterados pela outra pessoa" }).last();
      await expect(painel).toContainText("Valor");
      await expect(painel).toContainText("200000");
      await expect(painel).toContainText("150000");
      await expect(painel).toContainText("você também mudou este campo");
      await expect(painel).toContainText("Probabilidade");
      await expect(painel).toContainText("80");
      await expect(painel).toContainText("Próxima ação");
      await expect(painel).toContainText("enviar proposta");
      await expect(painel).toContainText("Follow-up");
      await expect(painel).toContainText("15/02/2027");
      await expect(painel).toContainText("Exclusiva");
      await page.getByRole("button", { name: "Reaplicar minhas mudanças" }).click();
      await expect(page.getByLabel(/Valor/)).toHaveValue("150000");
      await expect(page.getByLabel(/Probabilidade/)).toHaveValue("80");
      await expect(page.getByLabel("Próxima ação")).toHaveValue("enviar proposta");
      await expect(page.getByText(/você também mudou este campo/)).toBeVisible();
    });

    test("editar com rascunho pede confirmação antes de substituir", async ({ page }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/pipeline", { waitUntil: "networkidle" });
      await page.getByLabel("Título", { exact: true }).fill(`Item para editar ${width}`);
      await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
      await expect(page.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();
      await page.getByLabel("Título", { exact: true }).fill("Rascunho não salvo");
      const card = page.locator("article.card", { hasText: `Item para editar ${width}` });
      await card.getByRole("button", { name: "Editar" }).click();
      await expect(page.getByText(/descartar o que está no formulário/)).toBeVisible();
      await page.getByRole("button", { name: "Manter o que digitei" }).click();
      await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Rascunho não salvo");
      await card.getByRole("button", { name: "Editar" }).click();
      await page.getByRole("button", { name: "Descartar e editar" }).click();
      await expect(page.getByLabel("Título", { exact: true })).toHaveValue(`Item para editar ${width}`);
    });

    test("lista carregando ou com API fora não diz que está vazia", async ({ page }) => {
      await entrarComo(page, tokens().comercial);
      await page.route("**/api/oportunidades", async (route) => {
        if (route.request().method() === "GET") {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          await route.abort();
          return;
        }
        await route.continue();
      });
      await page.goto("/pipeline");
      await expect(page.getByText(/Carregando oportunidades/)).toBeVisible();
      await expect(page.getByText(/Pipeline compartilhado vazio/)).toHaveCount(0);
      await expect(page.getByText(/Não foi possível carregar as oportunidades/)).toBeVisible();
      await expect(page.getByText(/Pipeline compartilhado vazio/)).toHaveCount(0);
      await page.unroute("**/api/oportunidades");
      await page.route("**/api/rfqs", (route) =>
        route.request().method() === "GET" ? route.abort() : route.continue(),
      );
      await page.goto("/rfq");
      await expect(page.getByText(/Não foi possível carregar as RFQs/)).toBeVisible();
      await expect(page.getByText(/Nenhuma RFQ compartilhada ainda/)).toHaveCount(0);
    });

    test("segundo clique em salvar mantém a mensagem de sucesso", async ({ page }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/pipeline", { waitUntil: "networkidle" });
      await page.getByLabel("Título", { exact: true }).fill(`Clique duplo ${width}`);
      await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
      await expect(page.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();
      await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
      await expect(page.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();
      await expect(page.getByText(/Informe o título/)).toHaveCount(0);
    });

    test("trocar estágio pela lista mantém a probabilidade exata", async ({ page, request }) => {
      const criada = await request.post("/api/oportunidades", {
        headers: {
          "cf-access-jwt-assertion": tokens().comercial,
          origin: "http://127.0.0.1:3100",
        },
        data: {
          chaveEnvio: `estagio-${width}-${Date.now()}`,
          conta: "PRIO", titulo: `Estágio exato ${width}`, estagio: "qualificacao",
          valorBrl: 100000, probabilidade: 0.33333, exclusivaFrictape: false,
          proximaAcao: "", followUpDate: "",
        },
      });
      expect(criada.ok()).toBeTruthy();
      await entrarComo(page, tokens().comercial);
      await page.goto("/pipeline", { waitUntil: "networkidle" });
      const card = page.locator("article.card", { hasText: `Estágio exato ${width}` });
      await card.getByLabel(`Estágio de Estágio exato ${width}`).selectOption("proposta");
      await expect.poll(async () => {
        const lista = await request.get("/api/oportunidades", {
          headers: { "cf-access-jwt-assertion": tokens().comercial },
        });
        const corpo = (await lista.json()) as {
          itens: { title: string; probability: number; stage: string }[];
        };
        const item = corpo.itens.find((i) => i.title === `Estágio exato ${width}`);
        return item ? `${item.stage}:${item.probability}` : "ausente";
      }).toBe("proposta:0.33333");
    });

    test("confirmação de editar e avisos da lista aparecem onde a pessoa está", async ({ page, request }) => {
      for (let i = 1; i <= 6; i += 1) {
        const criada = await request.post("/api/oportunidades", {
          headers: { "cf-access-jwt-assertion": tokens().comercial, origin: "http://127.0.0.1:3100" },
          data: {
            chaveEnvio: `lista-${width}-${i}-${Date.now()}`, conta: "PRIO",
            titulo: `Item da lista ${i} ${width}`, estagio: "qualificacao",
            valorBrl: 100, probabilidade: null, exclusivaFrictape: false,
            proximaAcao: "", followUpDate: "",
          },
        });
        expect(criada.ok()).toBeTruthy();
      }
      await entrarComo(page, tokens().comercial);
      await page.goto("/pipeline", { waitUntil: "networkidle" });
      await page.getByLabel("Título", { exact: true }).fill("Rascunho longe da lista");
      const card = page.locator("article.card", { hasText: `Item da lista 1 ${width}` });
      await card.scrollIntoViewIfNeeded();
      await card.getByRole("button", { name: "Editar" }).click();
      const confirmar = card.getByRole("button", { name: "Descartar e editar" });
      await expect(confirmar).toBeVisible();
      const caixa = await confirmar.boundingBox();
      const altura = page.viewportSize()?.height ?? 0;
      expect(caixa).not.toBeNull();
      expect(caixa!.y).toBeGreaterThanOrEqual(0);
      expect(caixa!.y).toBeLessThan(altura);
      await card.getByRole("button", { name: "Manter o que digitei" }).click();

      // Trocar estágio e apagar avisam na área visível, mesmo sumindo o card.
      await card.getByLabel(`Estágio de Item da lista 1 ${width}`).selectOption("proposta");
      const avisoEstagio = page.getByText(/Estágio atualizado/);
      await expect(avisoEstagio).toBeVisible();
      const caixaEstagio = await avisoEstagio.boundingBox();
      expect(caixaEstagio!.y).toBeGreaterThanOrEqual(0);
      expect(caixaEstagio!.y).toBeLessThan(altura);
      await card.getByRole("button", { name: "Apagar" }).click();
      await card.getByRole("button", { name: "Confirmar apagar" }).click();
      const avisoApagar = page.getByText(/Oportunidade apagada/);
      await expect(avisoApagar).toBeVisible();
      const caixaApagar = await avisoApagar.boundingBox();
      expect(caixaApagar!.y).toBeGreaterThanOrEqual(0);
      expect(caixaApagar!.y).toBeLessThan(altura);
    });

    test("confirmação de editar RFQ aparece no card clicado", async ({ page, request }) => {
      for (let i = 1; i <= 6; i += 1) {
        const criada = await request.post("/api/rfqs", {
          headers: { "cf-access-jwt-assertion": tokens().comercial, origin: "http://127.0.0.1:3100" },
          data: {
            chaveEnvio: `lista-rfq-${width}-${i}-${Date.now()}`, conta: "PRIO",
            titulo: `RFQ da lista ${i} ${width}`, referencia: "", prazo: "",
            texto: "luminária", exclusiva: false,
          },
        });
        expect(criada.ok()).toBeTruthy();
      }
      await entrarComo(page, tokens().comercial);
      await page.goto("/rfq", { waitUntil: "networkidle" });
      await page.getByLabel("Título da RFQ").fill("Rascunho de RFQ");
      const card = page.locator("article.card", { hasText: `RFQ da lista 1 ${width}` });
      await card.scrollIntoViewIfNeeded();
      await card.getByRole("button", { name: "Editar" }).click();
      const confirmar = card.getByRole("button", { name: "Descartar e editar" });
      await expect(confirmar).toBeVisible();
      const caixa = await confirmar.boundingBox();
      expect(caixa!.y).toBeGreaterThanOrEqual(0);
      expect(caixa!.y).toBeLessThan(page.viewportSize()?.height ?? 0);
    });

    for (const mudou of [false, true]) {
      test(`reenvio de oportunidade alterada por outra pessoa vira conflito (mudou=${mudou})`, async ({ page, request }) => {
        await entrarComo(page, tokens().comercial);
        await page.goto("/pipeline", { waitUntil: "networkidle" });
        await page.getByLabel("Conta", { exact: true }).fill("PRIO");
        await page.getByLabel("Título", { exact: true }).fill(`Reenvio conflito ${width} ${mudou}`);
        await page.getByLabel(/Valor/).fill("100");
        let primeira = true;
        await page.route("**/api/oportunidades", async (route) => {
          if (route.request().method() === "POST" && primeira) {
            primeira = false;
            await route.fetch();
            await route.abort();
            return;
          }
          await route.continue();
        });
        await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
        await expect(page.getByText(/API fora do ar/)).toBeVisible();

        const lista = await request.get("/api/oportunidades", {
          headers: { "cf-access-jwt-assertion": tokens().diretora },
        });
        const item = ((await lista.json()) as { itens: { id: string; title: string; versao: number }[] })
          .itens.find((i) => i.title === `Reenvio conflito ${width} ${mudou}`)!;
        const alterada = await request.patch(`/api/oportunidades/${item.id}`, {
          headers: { "cf-access-jwt-assertion": tokens().diretora, origin: "http://127.0.0.1:3100" },
          data: {
            conta: "PRIO", titulo: item.title, estagio: "ganha", valorBrl: 777,
            probabilidade: null, exclusivaFrictape: true, proximaAcao: "assinar",
            followUpDate: "2027-03-01", versao: item.versao,
          },
        });
        expect(alterada.ok()).toBeTruthy();

        if (mudou) await page.getByLabel(/Probabilidade/).fill("50");
        await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
        const painel = page.locator("div", { hasText: "Campos alterados pela outra pessoa" }).last();
        await expect(painel).toContainText("Ganha");
        await expect(painel).toContainText("777");
        await expect(painel).toContainText("assinar");
        await expect(painel).toContainText("Exclusiva");
        await expect(painel).toContainText("Exclusiva: Sim");
        await expect(painel).not.toContainText("Exclusiva: true");
        await expect(painel).toContainText("01/03/2027");
        await expect(page.getByText(/primeiro envio já tinha sido gravado/)).toBeVisible();

        // Salvar antes de reaplicar não grava por cima da versão da colega.
        // Esperar a resposta 409: conferir texto já visível não sincroniza.
        await Promise.all([
          page.waitForResponse((resposta) =>
            resposta.request().method() === "PATCH" &&
            resposta.url().includes("/api/oportunidades/") && resposta.status() === 409),
          page.getByRole("button", { name: "Salvar alterações" }).click(),
        ]);
        await expect(painel).toContainText("777");
        const depois = await request.get("/api/oportunidades", {
          headers: { "cf-access-jwt-assertion": tokens().diretora },
        });
        const atual = ((await depois.json()) as {
          itens: { title: string; valueBrl: number; stage: string; nextAction: string }[];
        }).itens.find((i) => i.title === item.title)!;
        expect(atual).toMatchObject({ valueBrl: 777, stage: "ganha", nextAction: "assinar" });

        await page.getByRole("button", { name: "Reaplicar minhas mudanças" }).click();
        await expect(page.getByLabel(/Valor/)).toHaveValue("777");
        await expect(page.getByLabel("Próxima ação")).toHaveValue("assinar");
        if (mudou) {
          await expect(page.getByLabel(/Probabilidade/)).toHaveValue("50");
          await page.getByRole("button", { name: "Salvar alterações" }).click();
          await expect(page.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();
        }
      });

      test(`reenvio de RFQ alterada por outra pessoa vira conflito (mudou=${mudou})`, async ({ page, request }) => {
        await entrarComo(page, tokens().comercial);
        await page.goto("/rfq", { waitUntil: "networkidle" });
        await page.getByLabel("Conta", { exact: true }).fill("PRIO");
        await page.getByLabel("Título da RFQ").fill(`Reenvio RFQ ${width} ${mudou}`);
        await page.getByLabel(/Texto da RFQ/).fill("texto original com luminária");
        let primeira = true;
        await page.route("**/api/rfqs", async (route) => {
          if (route.request().method() === "POST" && primeira) {
            primeira = false;
            await route.fetch();
            await route.abort();
            return;
          }
          await route.continue();
        });
        await page.getByRole("button", { name: "Salvar RFQ" }).click();
        await expect(page.getByText(/API fora do ar/)).toBeVisible();

        const lista = await request.get("/api/rfqs", {
          headers: { "cf-access-jwt-assertion": tokens().diretora },
        });
        const item = ((await lista.json()) as { itens: { id: string; title: string; versao: number }[] })
          .itens.find((i) => i.title === `Reenvio RFQ ${width} ${mudou}`)!;
        const alterada = await request.patch(`/api/rfqs/${item.id}`, {
          headers: { "cf-access-jwt-assertion": tokens().diretora, origin: "http://127.0.0.1:3100" },
          data: {
            conta: "PRIO", titulo: `Reenvio RFQ revisada ${width} ${mudou}`,
            referencia: "REF-DIRETORA", prazo: "10/02/2027",
            texto: "texto revisado pela diretora com luminária", exclusiva: false,
            versao: item.versao,
          },
        });
        expect(alterada.ok()).toBeTruthy();

        if (mudou) await page.getByLabel("Referência do processo").fill("MINHA-REF");
        await page.getByRole("button", { name: "Salvar RFQ" }).click();
        const painel = page.locator("div", { hasText: "Campos alterados pela outra pessoa" }).last();
        await expect(painel).toContainText(`Reenvio RFQ revisada ${width} ${mudou}`);
        await expect(painel).toContainText("texto revisado pela diretora");
        await expect(page.getByText(/primeiro envio já tinha sido gravado/)).toBeVisible();

        await Promise.all([
          page.waitForResponse((resposta) =>
            resposta.request().method() === "PATCH" &&
            resposta.url().includes("/api/rfqs/") && resposta.status() === 409),
          page.getByRole("button", { name: "Salvar alterações" }).click(),
        ]);
        await expect(painel).toContainText("texto revisado pela diretora");
        await page.getByRole("button", { name: "Reaplicar minhas mudanças" }).click();
        await expect(page.getByLabel("Título da RFQ")).toHaveValue(`Reenvio RFQ revisada ${width} ${mudou}`);
        await expect(page.getByLabel(/Texto da RFQ/)).toHaveValue("texto revisado pela diretora com luminária");
        if (mudou) {
          await expect(page.getByLabel("Referência do processo")).toHaveValue("MINHA-REF");
          await page.getByRole("button", { name: "Salvar alterações" }).click();
          await expect(page.getByText(/RFQ salva e compartilhada/)).toBeVisible();
        }
      });
    }

    test("corrida no conflito da RFQ: salvar e reaplicar desabilitados com resposta segurada", async ({ page, request }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/rfq", { waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill("PRIO");
      await page.getByLabel("Título da RFQ").fill(`Corrida RFQ ${width}`);
      await page.getByLabel(/Texto da RFQ/).fill("texto original com luminária");
      await page.getByRole("button", { name: "Salvar RFQ" }).click();
      await expect(page.getByText(/RFQ salva e compartilhada/)).toBeVisible();
      const card = page.locator("article.card", { hasText: `Corrida RFQ ${width}` });
      await card.getByRole("button", { name: "Editar" }).click();
      await expect(page.getByLabel(/Texto da RFQ/)).toHaveValue("texto original com luminária");
      const lista = await request.get("/api/rfqs", {
        headers: { "cf-access-jwt-assertion": tokens().diretora },
      });
      const item = ((await lista.json()) as { itens: { id: string; title: string; versao: number }[] })
        .itens.find((i) => i.title === `Corrida RFQ ${width}`)!;
      const alterada = await request.patch(`/api/rfqs/${item.id}`, {
        headers: { "cf-access-jwt-assertion": tokens().diretora, origin: "http://127.0.0.1:3100" },
        data: {
          conta: "PRIO", titulo: `Corrida RFQ revisada ${width}`, referencia: "REF-DIRETORA",
          prazo: "10/02/2027", texto: "texto revisado pela diretora com luminária",
          exclusiva: false, versao: item.versao,
        },
      });
      expect(alterada.ok()).toBeTruthy();
      await page.getByLabel("Referência do processo").fill("MINHA-REF");
      await Promise.all([
        page.waitForResponse((resposta) =>
          resposta.request().method() === "PATCH" && resposta.status() === 409),
        page.getByRole("button", { name: "Salvar alterações" }).click(),
      ]);
      await expect(page.getByRole("button", { name: "Reaplicar minhas mudanças" })).toBeVisible();

      // Segura a resposta do próximo salvamento: nada de reaplicar/salvar
      // no meio, nenhum segundo PATCH, e a resposta atrasada não desfaz.
      let liberar!: () => void;
      const segurada = new Promise<void>((resolve) => { liberar = resolve; });
      let patches = 0;
      await page.route("**/api/rfqs/*", async (route) => {
        if (route.request().method() !== "PATCH") return route.continue();
        patches += 1;
        const resposta = await route.fetch();
        await segurada;
        await route.fulfill({ response: resposta });
      });
      await page.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(page.getByRole("button", { name: "Salvar alterações" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "Reaplicar minhas mudanças" })).toBeDisabled();
      expect(patches).toBe(1);
      liberar();
      await expect(page.getByRole("button", { name: "Reaplicar minhas mudanças" })).toBeEnabled();
      await expect(page.getByLabel("Referência do processo")).toHaveValue("MINHA-REF");
      await page.getByRole("button", { name: "Reaplicar minhas mudanças" }).click();
      await expect(page.getByLabel("Título da RFQ")).toHaveValue(`Corrida RFQ revisada ${width}`);
      await page.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(page.getByText(/RFQ salva e compartilhada/)).toBeVisible();
    });

    test("corrida no conflito do Pipeline: salvar e reaplicar desabilitados com resposta segurada", async ({ page, request }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/pipeline", { waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill("PRIO");
      await page.getByLabel("Título", { exact: true }).fill(`Corrida Pipeline ${width}`);
      await page.getByLabel(/Valor/).fill("100");
      await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
      await expect(page.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();
      const card = page.locator("article.card", { hasText: `Corrida Pipeline ${width}` });
      await card.getByRole("button", { name: "Editar" }).click();
      await expect(page.getByLabel(/Valor/)).toHaveValue("100");
      const lista = await request.get("/api/oportunidades", {
        headers: { "cf-access-jwt-assertion": tokens().diretora },
      });
      const item = ((await lista.json()) as { itens: { id: string; title: string; versao: number }[] })
        .itens.find((i) => i.title === `Corrida Pipeline ${width}`)!;
      const alterada = await request.patch(`/api/oportunidades/${item.id}`, {
        headers: { "cf-access-jwt-assertion": tokens().diretora, origin: "http://127.0.0.1:3100" },
        data: {
          conta: "PRIO", titulo: item.title, estagio: "ganha", valorBrl: 777,
          probabilidade: null, exclusivaFrictape: true, proximaAcao: "assinar",
          followUpDate: "2027-03-01", versao: item.versao,
        },
      });
      expect(alterada.ok()).toBeTruthy();
      await page.getByLabel(/Probabilidade/).fill("50");
      await Promise.all([
        page.waitForResponse((resposta) =>
          resposta.request().method() === "PATCH" && resposta.status() === 409),
        page.getByRole("button", { name: "Salvar alterações" }).click(),
      ]);
      await expect(page.getByRole("button", { name: "Reaplicar minhas mudanças" })).toBeVisible();

      let liberar!: () => void;
      const segurada = new Promise<void>((resolve) => { liberar = resolve; });
      let patches = 0;
      await page.route("**/api/oportunidades/*", async (route) => {
        if (route.request().method() !== "PATCH") return route.continue();
        patches += 1;
        const resposta = await route.fetch();
        await segurada;
        await route.fulfill({ response: resposta });
      });
      await page.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(page.getByRole("button", { name: "Salvar alterações" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "Reaplicar minhas mudanças" })).toBeDisabled();
      expect(patches).toBe(1);
      liberar();
      await expect(page.getByRole("button", { name: "Reaplicar minhas mudanças" })).toBeEnabled();
      await expect(page.getByLabel(/Probabilidade/)).toHaveValue("50");
      await page.getByRole("button", { name: "Reaplicar minhas mudanças" }).click();
      await expect(page.getByLabel(/Valor/)).toHaveValue("777");
      await page.getByRole("button", { name: "Salvar alterações" }).click();
      await expect(page.getByText(/Oportunidade salva e compartilhada/)).toBeVisible();
    });
  });
}
