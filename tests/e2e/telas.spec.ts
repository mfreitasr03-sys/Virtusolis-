import { expect, test, type Page } from "@playwright/test";
import { cadastrarEquipe, entrarComo, importarBaseExemplo, limparItens, limparWorkspace, tokens } from "./tokens";

// RFQs e Pipeline moram no banco: entra como administrador fictício e cada
// teste começa com as listas vazias.
test.beforeEach(async ({ page, request }) => {
  await cadastrarEquipe(request);
  await limparItens(request);
  await limparWorkspace(request);
  await importarBaseExemplo(request);
  await entrarComo(page, tokens().admin);
});

const ROUTES = ["/", "/radar", "/rfq", "/tradutor", "/pipeline", "/cotacoes", "/conhecimento", "/workspace"];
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
  test(`8 telas em ${width}px`, async ({ page }) => {
    for (const route of ROUTES) await visit(page, route, width);
  });

  test(`8 telas em ${width}px com localStorage bloqueado`, async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("bloqueado", "SecurityError");
        },
      });
    });
    for (const route of ROUTES) await visit(page, route, width);
  });

  test(`8 telas em ${width}px com relógio em 10/01/2027`, async ({ page }) => {
    await page.clock.install({ time: new Date("2027-01-10T12:00:00-03:00") });
    for (const route of ROUTES) await visit(page, route, width);
    await page.goto("/rfq", { waitUntil: "networkidle" });
    await expect(page.getByText(/EXEMPLO REAL/)).toHaveCount(0);
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByText(/RFQ real em destaque/)).toHaveCount(0);
  });
}

test("API fora do ar não mostra salvo, não cria registro e mantém o digitado", async ({ page }) => {
  await page.route("**/api/oportunidades", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await page.goto("/pipeline");
  await page.getByLabel(/Título/).fill("Oportunidade sem gravação");
  await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
  await expect(page.getByText(/API fora do ar.*Nada foi salvo neste navegador/)).toBeVisible();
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
    await page.getByLabel("Título da RFQ").fill(`Rede #1 antiderrapante ${width}`);
    await page.getByRole("button", { name: "Salvar RFQ" }).click();
    await page.getByRole("link", { name: "Levar ao Pipeline" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("Petróleo & Gás 100%");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue(`Rede #1 antiderrapante ${width}`);
    await expect(page.getByLabel(/Valor/)).toHaveValue("");
    await expect(page.getByLabel(/Probabilidade/)).toHaveValue("");
    await expect(page.getByLabel(/Proposta exclusiva/)).not.toBeChecked();

    // Apagar o título é respeitado; recarregar o link preenche de novo, sem erro.
    await page.getByLabel("Título", { exact: true }).fill("");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("");
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue(`Rede #1 antiderrapante ${width}`);

    // Salvar limpa o formulário; preencher igual avisa duplicada e ainda salva.
    await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
    await expect(page.locator("article.card strong", { hasText: `Rede #1 antiderrapante ${width}` })).toHaveCount(1);
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("");
    await page.getByLabel("Conta", { exact: true }).fill("petroleo & gas 100%");
    await page.getByLabel("Título", { exact: true }).fill(`rede #1 antiderrapante ${width}`);
    await expect(page.getByText("Já existe uma oportunidade com esta conta e este título.")).toBeVisible();
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Adicionar ao Pipeline" }).click();
    await expect(page.locator("article.card strong", { hasText: `Rede #1 antiderrapante ${width}` })).toHaveCount(2);

    // RFQ sem conta chega com Conta vazia.
    await page.goto("/rfq", { waitUntil: "networkidle" });
    await page.getByLabel("Título da RFQ").fill(`Iluminação sem conta ${width}`);
    await page.getByRole("button", { name: "Salvar RFQ" }).click();
    await page.locator("article.card", { hasText: `Iluminação sem conta ${width}` })
      .getByRole("link", { name: "Levar ao Pipeline" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue(`Iluminação sem conta ${width}`);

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

for (const width of WIDTHS) {
  test(`clicar no menu da própria tela não apaga campos do link em ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    await page.goto("/tradutor?conta=Petrobras&titulo=Rede&produto=Frictape", { waitUntil: "networkidle" });
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("Petrobras");
    if (width === 390) await page.getByRole("button", { name: "Mais" }).click();
    await page.getByRole("link", { name: "Technical Translator", exact: true }).click();
    await page.getByLabel("Notas de escopo").fill("x");
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("Petrobras");
    await expect(page.getByLabel("Título da RFQ")).toHaveValue("Rede");
    await expect(page.getByLabel("Produto")).toHaveValue("Frictape");

    await page.goto("/pipeline?conta=MODEC&titulo=Rede&exclusiva=1", { waitUntil: "networkidle" });
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("MODEC");
    await page.getByRole("link", { name: "Pipeline Intelligence", exact: true }).click();
    await page.getByLabel(/Próxima ação/).fill("x");
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("MODEC");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Rede");
    await expect(page.getByLabel(/Proposta exclusiva/)).toBeChecked();

    expect(errors, `menu da própria tela em ${width}px sem erro de página ou console`).toEqual([]);
  });

  test(`atalho a partir de RFQ com conta na URL vale a conta da RFQ em ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    async function salvarDePrio(conta: string, titulo: string) {
      await page.goto("/rfq?conta=PRIO", { waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill(conta);
      await page.getByLabel("Título da RFQ").fill(titulo);
      await page.getByRole("button", { name: "Salvar RFQ" }).click();
      return page.locator("article.card", { hasText: titulo });
    }

    const outra = await salvarDePrio("Equinor Brasil", `Rede antiderrapante de helideque ${width}`);
    await outra.getByRole("link", { name: "Preparar minuta" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("Equinor Brasil");

    const outraPipeline = await salvarDePrio("Equinor Brasil", `Iluminação de área classificada ${width}`);
    await outraPipeline.first().getByRole("link", { name: "Levar ao Pipeline" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("Equinor Brasil");

    const semConta = await salvarDePrio("", "Serviço geral sem conta");
    await semConta.getByRole("link", { name: "Preparar minuta" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("");

    const semContaPipeline = await salvarDePrio("", "Serviço geral sem conta pipeline");
    await semContaPipeline.getByRole("link", { name: "Levar ao Pipeline" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("");

    expect(errors, `atalho de RFQ com conta na URL em ${width}px sem erro`).toEqual([]);
  });
}

for (const width of WIDTHS) {
  test(`atalho RFQ para Translator em ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    async function salvarRfq(conta: string, titulo: string, texto = "") {
      await page.goto("/rfq", { waitUntil: "networkidle" });
      if (conta) await page.getByLabel("Conta", { exact: true }).fill(conta);
      await page.getByLabel("Título da RFQ").fill(titulo);
      await page.getByLabel("Referência do processo").fill("7004/2027");
      await page.getByLabel("Prazo de submissão").fill("04/01/2027");
      if (texto) await page.getByLabel(/Texto da RFQ/).fill(texto);
      await page.getByRole("button", { name: "Salvar RFQ" }).click();
      return page.locator("article.card", { hasText: titulo });
    }

    // Um produto, caracteres especiais: chega selecionado, texto colado fora.
    const unica = await salvarRfq("Petróleo & Gás 100%", `Rede #1 antiderrapante de helideque ${width}`, "TEXTO-COLADO-SECRETO");
    await unica.getByRole("link", { name: "Preparar minuta" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("Petróleo & Gás 100%");
    await expect(page.getByLabel("Título da RFQ")).toHaveValue(`Rede #1 antiderrapante de helideque ${width}`);
    await expect(page.getByLabel("Referência do processo")).toHaveValue("7004/2027");
    await expect(page.getByLabel("Prazo de submissão")).toHaveValue("04/01/2027");
    await expect(page.getByLabel("Produto")).toHaveValue("Frictape");
    await expect(page.getByLabel("Notas de escopo")).toHaveValue("");
    await expect(page.getByLabel("Minuta EN editável")).not.toHaveValue(/TEXTO-COLADO-SECRETO/);
    await expect(page.getByLabel("Minuta PT editável")).not.toHaveValue(/TEXTO-COLADO-SECRETO/);

    // Apagar campo preenchido é respeitado; recarregar preenche de novo.
    await page.getByLabel("Título da RFQ").fill("");
    await expect(page.getByLabel("Título da RFQ")).toHaveValue("");
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByLabel("Título da RFQ")).toHaveValue(`Rede #1 antiderrapante de helideque ${width}`);
    await expect(page.getByLabel("Produto")).toHaveValue("Frictape");

    // Trocar o produto atualiza as duas minutas.
    await page.getByLabel("Produto").selectOption("Roxtec");
    await expect(page.getByLabel("Minuta EN editável")).toHaveValue(/Roxtec/);
    await expect(page.getByLabel("Minuta PT editável")).toHaveValue(/Roxtec/);

    // Vários produtos: sistema não escolhe; compartilhar sai com título certo.
    const varios = await salvarRfq("Petrobras", "Rede antiderrapante e iluminação de área classificada");
    await varios.getByRole("link", { name: "Preparar minuta" }).click();
    await expect(page.getByLabel("Produto")).toHaveValue("");
    await expect(page.getByLabel("Produto").locator("option:checked")).toHaveText("Escolha o produto");
    await expect(page.getByLabel("Minuta EN editável")).toHaveValue(/\[product to be confirmed\]/);
    await expect(page.getByLabel("Minuta PT editável")).toHaveValue(/\[produto a confirmar\]/);
    await page.getByRole("button", { name: "Compartilhar em #comex-importacao" }).click();
    await expect(page.getByText("Compartilhado em #comex-importacao.")).toBeVisible();
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "#comex-importacao" }).click();
    await expect(page.locator("section").first().locator("article.card strong", { hasText: "Minuta fábrica: produto a confirmar — Petrobras" })).toHaveCount(1);

    // Nenhum produto e sem conta: conta vazia, sem conta fantasma nas minutas.
    const semConta = await salvarRfq("", "Serviço geral offshore");
    await semConta.getByRole("link", { name: "Preparar minuta" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Produto")).toHaveValue("");
    await expect(page.getByLabel("Minuta EN editável")).not.toHaveValue(/Conta a confirmar/);
    await expect(page.getByLabel("Minuta PT editável")).not.toHaveValue(/Conta a confirmar/);

    // Título com desconto: trava de margem bloqueia copiar e compartilhar.
    const desconto = await salvarRfq("PRIO", "Iluminação de área classificada com desconto");
    await desconto.getByRole("link", { name: "Preparar minuta" }).click();
    await expect(page.getByLabel("Produto")).toHaveValue("Wolf Safety");
    await page.getByRole("button", { name: "Copiar EN" }).click();
    await expect(page.getByText(/Bloqueado: a minuta en contém margem\/desconto/)).toBeVisible();
    await page.getByRole("button", { name: "Compartilhar em #comex-importacao" }).click();
    await expect(page.getByText(/Bloqueado: a minuta EN contém margem\/desconto/)).toBeVisible();

    // Produto inválido no link não cai em Wolf; direto continua em Wolf.
    await page.goto("/tradutor?produto=Invalido&titulo=Teste", { waitUntil: "networkidle" });
    await expect(page.getByLabel("Produto")).toHaveValue("");
    await page.goto("/tradutor", { waitUntil: "networkidle" });
    await expect(page.getByLabel("Produto")).toHaveValue("Wolf Safety");
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("");

    // Levar ao Pipeline continua funcionando com Link.
    const pipeline = await salvarRfq("Equinor Brasil", `Iluminação de área classificada ${width}`);
    await pipeline.first().getByRole("link", { name: "Levar ao Pipeline" }).click();
    await expect(page.getByLabel("Conta", { exact: true })).toHaveValue("Equinor Brasil");
    await expect(page.getByLabel("Título", { exact: true })).toHaveValue(`Iluminação de área classificada ${width}`);

    expect(errors, `atalho translator em ${width}px sem erro de página ou console`).toEqual([]);
  });
}

for (const width of WIDTHS) {
  test(`atalho Radar para Workspace em ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    async function abrirPrimeiraConta(portal: string) {
      await page.goto("/radar", { waitUntil: "networkidle" });
      await page.getByLabel("Portal de RFQ").selectOption(portal);
      await page.getByRole("button", { name: "Filtrar" }).click();
      await page.locator(".account-list article.card a").first().click();
      await expect(page.getByRole("button", { name: "Compartilhar em #bd-operadoras" })).toBeVisible();
      return (await page.locator("article.card h2").first().textContent())?.trim() ?? "";
    }

    // Portal identificado: dois cliques criam um card; de novo cria o segundo.
    const identificada = await abrirPrimeiraConta("identificado");
    const primeiroEnvio = page.waitForResponse((r) => r.url().includes("/api/workspace") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Compartilhar em #bd-operadoras" }).dblclick();
    await primeiroEnvio;
    await expect(page.getByText("Compartilhado em #bd-operadoras.")).toBeVisible();
    // De propósito, depois da janela do clique repetido: cria o segundo.
    await page.waitForTimeout(1400);
    const segundoEnvio = page.waitForResponse((r) => r.url().includes("/api/workspace") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Compartilhar em #bd-operadoras" }).click();
    await segundoEnvio;
    await expect(page.getByText("Compartilhado em #bd-operadoras.")).toBeVisible();
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "#bd-operadoras" }).click();
    const cards = page.locator("section").first().locator("article.card", { hasText: `Conta: ${identificada}` });
    await expect(cards).toHaveCount(2);
    for (const campo of ["Nome:", "Prioridade:", "Segmento:", "Maior aderência:", "Oferta de abertura:", "Cross-sell:", "Portal:", "confiança", "Próxima ação de lista:"]) {
      await expect(cards.first()).toContainText(campo);
    }

    // Trocar de conta apaga a confirmação; portal não identificado sem confiança.
    const naoIdentificada = await abrirPrimeiraConta("nao-identificado");
    await expect(page.getByText("Compartilhado em #bd-operadoras.")).toHaveCount(0);
    await page.getByRole("button", { name: "Compartilhar em #bd-operadoras" }).click();
    await expect(page.getByText("Compartilhado em #bd-operadoras.")).toBeVisible();
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "#bd-operadoras" }).click();
    const cardSemPortal = page.locator("section").first().locator("article.card", { hasText: `Conta: ${naoIdentificada}` });
    await expect(cardSemPortal).toHaveCount(1);
    await expect(cardSemPortal).toContainText("Portal:");
    await expect(cardSemPortal).not.toContainText("confiança");

    expect(errors, `atalho radar workspace em ${width}px sem erro`).toEqual([]);
  });

  test(`compartilhar conta com API fora não confirma em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.route("**/api/workspace", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await page.goto("/radar", { waitUntil: "networkidle" });
    await page.locator(".account-list article.card a").first().click();
    await page.getByRole("button", { name: "Compartilhar em #bd-operadoras" }).click();
    await expect(page.getByText(/API fora do ar.*Nada foi salvo neste navegador/)).toBeVisible();
    await expect(page.getByText("Compartilhado em #bd-operadoras.")).toHaveCount(0);
    await page.unroute("**/api/workspace");
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "#bd-operadoras" }).click();
    await expect(page.getByText(/Compartilhe a partir de Radar, RFQ, Translator ou Dicas da tela/)).toBeVisible();
  });

  test(`compartilhar conta com localStorage bloqueado grava no banco em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("bloqueado", "SecurityError");
        },
      });
    });
    await page.goto("/radar", { waitUntil: "networkidle" });
    await page.locator(".account-list article.card a").first().click();
    await page.getByRole("button", { name: "Compartilhar em #bd-operadoras" }).click();
    await expect(page.getByText("Compartilhado em #bd-operadoras.")).toBeVisible();
  });
}
