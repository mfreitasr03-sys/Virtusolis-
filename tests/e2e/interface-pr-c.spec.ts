import { expect, test, type Page } from "@playwright/test";
import {
  cadastrarEquipe,
  entrarComo,
  importarBaseExemplo,
  limparItens,
  limparWorkspace,
  tokens,
} from "./tokens";

async function semTransbordar(page: Page) {
  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ request }) => {
  await cadastrarEquipe(request);
  await importarBaseExemplo(request);
  await limparItens(request);
  await limparWorkspace(request);
  const headers = {
    "cf-access-jwt-assertion": tokens().admin,
    origin: "http://127.0.0.1:3100",
  };
  for (const [indice, estagio, valorBrl, probabilidade] of [
    [1, "qualificacao", 180000, 0.3],
    [2, "proposta", 450000, 0.55],
    [3, "negociacao", 900000, 0.8],
  ] as const) {
    const resposta = await request.post("/api/oportunidades", {
      headers,
      data: {
        chaveEnvio: `pr-c-opp-${indice}-${Date.now()}`,
        conta: "Operadora Exemplo",
        titulo: `Demo PR C ${indice}`,
        estagio,
        valorBrl,
        probabilidade,
        exclusivaFrictape: false,
        proximaAcao: "Revisar demonstração",
        followUpDate: "2027-01-20",
      },
    });
    expect(resposta.ok()).toBeTruthy();
  }
  const mensagem = await request.post("/api/workspace", {
    headers,
    data: {
      chaveEnvio: `pr-c-workspace-${Date.now()}`,
      canal: "#bd-operadoras",
      tipo: "mensagem",
      texto: "Mensagem fictícia da apresentação.",
    },
  });
  expect(mensagem.ok()).toBeTruthy();
});

test("Dashboard não repete módulos nem bloco de backup; Backup tem tela própria do administrador", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });

  await expect(page.getByRole("heading", { name: "Módulos", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Módulos do sistema")).toHaveCount(0);
  await expect(page.locator("#backup")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Backup dos dados" })).toHaveCount(0);

  const menu = page.getByRole("navigation", { name: "Módulos" });
  await menu.getByRole("link", { name: "Backup", exact: true }).click();
  await expect(page).toHaveURL(/\/backup$/);
  await expect(page.getByRole("heading", { name: "Backup", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Backup dos dados" })).toBeVisible();

  await entrarComo(page, tokens().comercial);
  await page.goto("/backup", { waitUntil: "networkidle" });
  await expect(page.getByText(/Somente o administrador/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Exportar backup compartilhado/ })).toHaveCount(0);
});

test("telas da apresentação usam painéis e Pipeline em colunas sem arrastar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().admin);

  await page.goto("/rfq", { waitUntil: "networkidle" });
  await expect(page.getByLabel("Leitura com IA")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ler com IA" })).toBeVisible();

  await page.goto("/radar", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Contas priorizadas" })).toBeVisible();
  await page.getByRole("link", { name: /Operadora Exemplo/ }).first().click();
  await expect(page.getByLabel("Detalhe da conta")).toBeVisible();

  await page.goto("/pipeline", { waitUntil: "networkidle" });
  for (const estagio of ["Qualificação", "Proposta", "Negociação", "Fechamento", "Ganha", "Perdida"]) {
    await expect(page.getByLabel(`Coluna ${estagio}`)).toBeVisible();
  }
  await expect(page.locator("[draggable='true']")).toHaveCount(0);
  await expect(page.getByText(/sem arrastar/i).first()).toBeVisible();
  await expect(page.getByLabel("Coluna Qualificação").getByText("Demo PR C 1", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Coluna Proposta").getByText("Demo PR C 2", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Coluna Negociação").getByText("Demo PR C 3", { exact: true })).toBeVisible();

  await page.goto("/workspace?canal=%23bd-operadoras", { waitUntil: "networkidle" });
  await expect(page.getByLabel("Canais e regra do Workspace")).toBeVisible();
  await expect(page.getByRole("heading", { name: "#bd-operadoras", exact: true })).toBeVisible();
  await expect(page.getByLabel("Conversa em #bd-operadoras").getByText("Mensagem fictícia da apresentação.", { exact: true })).toBeVisible();
});

test("quatro telas em 390px não transbordam e mantêm alvos de toque", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().admin);

  for (const rota of ["/rfq", "/radar", "/pipeline", "/workspace?canal=%23bd-operadoras"]) {
    await page.goto(rota, { waitUntil: "networkidle" });
    if (rota === "/radar") {
      await page.getByRole("link", { name: /Operadora Exemplo/ }).first().click();
      await expect(page.getByLabel("Detalhe da conta")).toBeVisible();
    }
    if (rota === "/pipeline") {
      expect((await page.getByLabel("Estágio de Demo PR C 1").boundingBox())?.height ?? 0)
        .toBeGreaterThanOrEqual(44);
    }
    await semTransbordar(page);
    const menu = page.getByRole("navigation", { name: "Módulos" });
    for (const nome of ["Dashboard", "BD Radar", "RFQ Intelligence", "Pipeline Intelligence"]) {
      expect((await menu.getByRole("link", { name: nome, exact: true }).boundingBox())?.height ?? 0)
        .toBeGreaterThanOrEqual(44);
    }
    expect((await menu.getByRole("button", { name: "Mais" }).boundingBox())?.height ?? 0)
      .toBeGreaterThanOrEqual(44);
  }
});
