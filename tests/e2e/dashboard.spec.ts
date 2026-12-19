import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, importarBaseExemplo, limparItens, tokens } from "./tokens";

test.beforeEach(async ({ request }) => {
  await cadastrarEquipe(request);
  await importarBaseExemplo(request);
  await limparItens(request);
  const headers = {
    "cf-access-jwt-assertion": tokens().admin,
    origin: "http://127.0.0.1:3100",
  };
  const rfq = await request.post("/api/rfqs", {
    headers,
    data: {
      chaveEnvio: `dashboard-rfq-${Date.now()}`,
      conta: "Operadora Exemplo",
      titulo: "Demo dashboard helideck",
      referencia: "DEMO-DASH-01",
      prazo: "2027-01-20",
      texto: "Rede de helideck fictícia para o Dashboard.",
      exclusiva: false,
    },
  });
  expect(rfq.ok()).toBeTruthy();
  const oportunidade = await request.post("/api/oportunidades", {
    headers,
    data: {
      chaveEnvio: `dashboard-opp-${Date.now()}`,
      conta: "Operadora Exemplo",
      titulo: "Demo dashboard Frictape",
      estagio: "proposta",
      valorBrl: 450000,
      probabilidade: 0.55,
      exclusivaFrictape: false,
      proximaAcao: "Enviar proposta demo",
      followUpDate: "2027-01-15",
    },
  });
  expect(oportunidade.ok()).toBeTruthy();
});

test("Dashboard desktop mostra cards, gráficos, prazos e ações do administrador", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });

  const indicadores = page.getByLabel("Indicadores da base");
  await expect(indicadores.getByText("Contas ativas", { exact: true })).toBeVisible();
  await expect(indicadores.getByText("Contatos", { exact: true })).toBeVisible();
  await expect(indicadores.getByText("RFQs abertas", { exact: true })).toBeVisible();
  await expect(indicadores.getByText("Pipeline bruto", { exact: true })).toBeVisible();
  await expect(indicadores.getByText("Forecast ponderado", { exact: true })).toBeVisible();
  await expect(indicadores.getByText("Leituras IA", { exact: true })).toBeVisible();
  await expect(indicadores.getByRole("heading", { name: "Contas por prioridade" })).toBeVisible();
  await expect(indicadores.getByRole("heading", { name: "Pipeline por estágio" })).toBeVisible();
  await expect(indicadores.getByRole("heading", { name: "Oportunidades por produto de abertura" })).toBeVisible();
  await expect(indicadores.getByText("Frictape", { exact: true })).toBeVisible();
  await expect(indicadores.getByText("DEMO-DASH-01", { exact: true })).toBeVisible();
  await expect(indicadores.getByText("20/01/2027", { exact: true })).toBeVisible();
  await expect(indicadores.getByRole("link", { name: "+ Nova RFQ" })).toBeVisible();
  await expect(indicadores.getByRole("link", { name: "Importar base do Radar" })).toBeVisible();
  await expect(indicadores.getByRole("link", { name: "Abrir Workspace" })).toBeVisible();
  await expect(indicadores.getByRole("link", { name: "Backup dos dados" })).toBeVisible();
  await expect(indicadores.getByText(/^Margem:/)).toBeVisible();
});

test("Dashboard corta contatos e margem dos papéis sem permissão", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  await entrarComo(page, tokens().procurement);
  await page.goto("/", { waitUntil: "networkidle" });
  let indicadores = page.getByLabel("Indicadores da base");
  await expect(indicadores.getByText("Contatos", { exact: true })).toBeVisible();
  await expect(indicadores.getByText(/^Margem:/)).toHaveCount(0);
  await expect(indicadores.getByRole("link", { name: "Importar base do Radar" })).toHaveCount(0);
  await expect(indicadores.getByRole("link", { name: "Backup dos dados" })).toHaveCount(0);

  for (const papel of ["processos", "estagiaria"] as const) {
    await entrarComo(page, tokens()[papel]);
    await page.goto("/", { waitUntil: "networkidle" });
    indicadores = page.getByLabel("Indicadores da base");
    await expect(indicadores.getByText("Contas ativas", { exact: true })).toBeVisible();
    await expect(indicadores.getByText("Contatos", { exact: true })).toHaveCount(0);
    await expect(indicadores.getByText(/^Margem:/)).toHaveCount(0);
    await expect(indicadores.getByRole("link", { name: "Importar base do Radar" })).toHaveCount(0);
    await expect(indicadores.getByRole("link", { name: "Backup dos dados" })).toHaveCount(0);
  }
});

const cardsClicaveis = [
  ["Contas ativas", "/radar"],
  ["Contatos", "/radar"],
  ["RFQs abertas", "/rfq"],
  ["Pipeline bruto", "/pipeline"],
  ["Forecast ponderado", "/pipeline"],
  ["Leituras IA", "/rfq"],
  ["Contas por prioridade", "/radar"],
  ["Pipeline por estágio", "/pipeline"],
  ["Oportunidades por produto de abertura", "/pipeline"],
  ["Próximos prazos de RFQ", "/rfq"],
] as const;

for (const largura of [1280, 390]) {
  test(`Dashboard em ${largura}px abre a tela de cada card clicável e volta`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: largura === 390 ? 844 : 900 });
    await entrarComo(page, tokens().admin);

    for (const [nome, destino] of cardsClicaveis) {
      await page.goto("/", { waitUntil: "networkidle" });
      const indicadores = page.getByLabel("Indicadores da base");
      const card = indicadores.getByRole("link", { name: new RegExp(`^${nome}`) });
      await expect(card).toHaveAttribute("href", destino);
      await card.click();
      await expect(page).toHaveURL(new RegExp(`${destino}$`));
      await page.goBack({ waitUntil: "networkidle" });
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    }
  });
}

test("Cards do Dashboard respeitam procurement e estagiária", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  await entrarComo(page, tokens().procurement);
  await page.goto("/", { waitUntil: "networkidle" });
  let indicadores = page.getByLabel("Indicadores da base");
  await expect(indicadores.getByRole("link", { name: /^Contatos/ })).toHaveAttribute("href", "/radar");
  await expect(indicadores.getByText(/^Margem:/)).toHaveCount(0);
  await indicadores.getByRole("link", { name: /^Contatos/ }).click();
  await expect(page).toHaveURL(/\/radar$/);

  await entrarComo(page, tokens().estagiaria);
  await page.goto("/", { waitUntil: "networkidle" });
  indicadores = page.getByLabel("Indicadores da base");
  await expect(indicadores.getByRole("link", { name: /^Contatos/ })).toHaveCount(0);
  await expect(indicadores.getByText(/^Margem:/)).toHaveCount(0);
  await indicadores.getByRole("link", { name: /^Contas ativas/ }).click();
  await expect(page).toHaveURL(/\/radar$/);
  await expect(page.getByText(/conta\(s\) ativa\(s\)/)).toBeVisible();
  await expect(page.getByText("Contatos", { exact: true })).toHaveCount(0);
});

test("Dashboard celular em 390px não transborda e ações têm toque de 44px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });

  const indicadores = page.getByLabel("Indicadores da base");
  await expect(indicadores.getByText("Pipeline bruto", { exact: true })).toBeVisible();
  await expect(indicadores.getByRole("heading", { name: "Contas por prioridade" })).toBeVisible();
  for (const nome of ["+ Nova RFQ", "Importar base do Radar", "Abrir Workspace", "Backup dos dados"]) {
    const acao = indicadores.getByRole("link", { name: nome });
    await expect(acao).toBeVisible();
    expect((await acao.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
