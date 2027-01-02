import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, importarBaseExemplo, tokens } from "./tokens";

test.beforeEach(async ({ request }) => {
  await cadastrarEquipe(request);
  await importarBaseExemplo(request);
  const ativo = (id: string, pais: string, prioridade?: string) => ({
    linha: 2,
    dados: {
      ID: id,
      País: pais,
      "Unidade / nome comercial": `FPSO ${id}`,
      "Operador do campo / ativo": "Operadora Exemplo",
      Status: "Em operação",
      ...(prioridade ? { "Prioridade comercial sugerida": prioridade } : {}),
    },
  });
  const importada = await request.post("/api/inteligencia-offshore/confirmar", {
    headers: { cookie: tokens().admin, origin: "http://127.0.0.1:3100" },
    data: {
      ativos: [
        ativo("zz-dash2027-a1", "Brasil", "Alta"),
        ativo("zz-dash2027-a2", "Brasil"),
        ativo("zz-dash2027-a3", "Argentina"),
        ativo("zz-dash2027-a4", "Colômbia"),
        ativo("zz-dash2027-a5", "Equador"),
        ativo("zz-dash2027-a6", "Peru"),
        ativo("zz-dash2027-a7", "Suriname"),
      ],
      projetos: [{
        linha: 2,
        dados: {
          ID: "zz-dash2027-p1",
          País: "Guiana",
          "Projeto / unidade": "Projeto Exemplo",
          Operador: "Operadora Exemplo",
          Status: "Em construção",
        },
      }],
    },
  });
  expect(importada.ok()).toBeTruthy();
});

test("Dashboard 2027 mostra mapa da América do Sul com contagem real por país", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });

  const mapa = page.getByRole("region", { name: /Inteligência Offshore: mapa da América do Sul/ });
  await expect(mapa).toBeVisible();
  await expect(mapa.getByRole("heading", { name: "América do Sul" })).toBeVisible();
  await expect(mapa.getByText(/registros importados/)).toBeVisible();
  await expect(mapa.locator(".dashboard-mapa-paises li", { hasText: "Brasil" })).toBeVisible();
  await expect(mapa.locator(".dashboard-mapa-paises li", { hasText: "Argentina" })).toBeVisible();
  await expect(mapa.getByText(/mapa da América do Sul/)).toBeVisible();
  await expect(mapa.locator(".dashboard-mapa-base")).toHaveAttribute("src", "/mapa-america-do-sul.svg");
  await expect(mapa.locator(".dashboard-mapa-svg")).toHaveAttribute("viewBox", "0 0 800 1000");
  await expect(mapa.getByText("África")).toHaveCount(0);
  // Números dos marcadores vêm dos registros importados neste teste.
  await expect(mapa.locator(".mapa-numero")).toHaveText(["2", "1", "1", "1", "1", "1", "1"]);
  const sobreposicoes = await mapa.locator(".mapa-rotulo").evaluateAll((rotulos) => {
    const caixas = rotulos.map((rotulo) => {
      const caixa = rotulo.getBoundingClientRect();
      return { texto: rotulo.textContent, esquerda: caixa.left, direita: caixa.right, topo: caixa.top, base: caixa.bottom };
    });
    return caixas.flatMap((a, i) => caixas.slice(i + 1)
      .filter((b) => a.esquerda < b.direita && b.esquerda < a.direita && a.topo < b.base && b.topo < a.base)
      .map((b) => `${a.texto} x ${b.texto}`));
  });
  expect(sobreposicoes).toEqual([]);

  await mapa.getByRole("link", { name: "América do Sul" }).click();
  await expect(page).toHaveURL(/\/inteligencia-offshore$/);
});

test("Dashboard 2027 celular não transborda e papel sem Inteligência não vê o mapa", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "América do Sul" })).toBeVisible();
  const overflow = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  await entrarComo(page, tokens().estagiaria);
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "América do Sul" })).toHaveCount(0);
});

test("marcador do mapa abre Inteligência Offshore com filtro de país da URL", async ({ page }) => {
  await entrarComo(page, tokens().admin);
  await page.goto("/", { waitUntil: "networkidle" });

  // Marcador (número/nome) do Brasil: 2 ativos importados neste teste.
  await page.getByRole("link", { name: /Brasil: 2 registro/ }).first().click();
  await expect(page).toHaveURL(/\/inteligencia-offshore\?pais=Brasil$/);
  await expect(page.getByLabel("País", { exact: true })).toHaveValue("Brasil");
  await expect(page.getByText(/2 de \d+ registro/)).toBeVisible();

  // Atualizar a página mantém o filtro; limpar mostra a lista completa.
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByLabel("País", { exact: true })).toHaveValue("Brasil");
  await page.getByLabel("País", { exact: true }).selectOption("");
  await expect(page).toHaveURL(/\/inteligencia-offshore$/);
  await expect(page.getByText(/^(\d+) de \1 registro/)).toBeVisible();

  // Lista de países ao lado também filtra; Voltar retorna ao Dashboard.
  await page.goto("/", { waitUntil: "networkidle" });
  await page.locator(".dashboard-mapa-pais-link", { hasText: "Argentina" }).click();
  await expect(page).toHaveURL(/pais=Argentina/);
  await expect(page.getByLabel("País", { exact: true })).toHaveValue("Argentina");
  await expect(page.getByText(/1 de \d+ registro/)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);

  // País inexistente na URL mostra a lista completa.
  await page.goto("/inteligencia-offshore?pais=Narnia", { waitUntil: "networkidle" });
  await expect(page.getByLabel("País", { exact: true })).toHaveValue("");
  await expect(page.getByText(/^(\d+) de \1 registro/)).toBeVisible();
});
