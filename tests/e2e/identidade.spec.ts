import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/**
 * Identidade no navegador sobre os arquivos de publicação servidos pelo
 * wrangler, com D1 local e token assinado pela chave gerada na hora
 * (scripts/servidor-e2e.mjs). Nomes e e-mails fictícios.
 */
// Lido dentro do teste, não na coleta: o arquivo é gerado pelo servidor
// de e2e ao subir, depois que o Playwright já coletou os testes.
function tokens() {
  return JSON.parse(readFileSync("tests/e2e/.identidade-e2e.json", "utf8")) as {
    admin: string;
    semCadastro: string;
    naoAdmin1280: string;
    naoAdmin390: string;
  };
}

for (const width of [1280, 390]) {
  test(`administrador conectado cadastra, troca papel e desativa em ${width}px`, async ({
    browser,
  }) => {
    const contexto = await browser.newContext({
      baseURL: "http://127.0.0.1:3100",
      viewport: { width, height: width === 390 ? 844 : 900 },
      extraHTTPHeaders: { "cf-access-jwt-assertion": tokens().admin },
    });
    const page = await contexto.newPage();
    await page.goto("/");
    await expect(page.getByText(/Conectado:/)).toBeVisible();
    if (width === 390) await page.getByRole("button", { name: "Mais" }).click();
    await page.getByRole("link", { name: "Pessoas e papéis" }).click();
    await expect(page.getByRole("heading", { name: /Pessoas/ })).toBeVisible();

    const email = `comercial-${width}@exemplo.test`;
    const nome = `Comercial Exemplo ${width}`;
    await page.getByLabel("Nome", { exact: true }).fill(nome);
    await page.getByLabel("E-mail do login").fill(email);
    await page.getByRole("button", { name: "Cadastrar" }).click();
    await expect(page.getByText("Pessoa cadastrada.")).toBeVisible();
    await expect(page.getByLabel(`E-mail de ${nome}`)).toHaveValue(email);

    await page.getByLabel(`Papel de ${nome}`).selectOption("estagiaria");
    await page.getByRole("button", { name: `Salvar ${nome}` }).click();
    await expect(page.getByText("Alteração salva.")).toBeVisible();

    await page.getByRole("button", { name: `Desativar ${nome}` }).click();
    await expect(page.getByText(`${nome} (desativada)`)).toBeVisible();
    await contexto.close();
  });

  test(`login sem cadastro vê só o aviso em ${width}px`, async ({ browser }) => {
    const contexto = await browser.newContext({
      baseURL: "http://127.0.0.1:3100",
      viewport: { width, height: width === 390 ? 844 : 900 },
      extraHTTPHeaders: { "cf-access-jwt-assertion": tokens().semCadastro },
    });
    const page = await contexto.newPage();
    await page.goto("/");
    await expect(page.getByText(/ainda não está cadastrado/)).toBeVisible();
    await expect(page.getByRole("link", { name: "BD Radar" })).toHaveCount(0);
    await contexto.close();
  });


  test(`aba antiga envia só o que mudou e não regrava o papel anterior em ${width}px`, async ({
    browser,
  }) => {
    const contexto = await browser.newContext({
      baseURL: "http://127.0.0.1:3100",
      viewport: { width, height: width === 390 ? 844 : 900 },
      extraHTTPHeaders: { "cf-access-jwt-assertion": tokens().admin },
    });
    const abaA = await contexto.newPage();
    const abaB = await contexto.newPage();
    const corpos: unknown[] = [];
    await abaA.route("**/api/pessoas/*", async (rota) => {
      if (rota.request().method() === "PATCH") {
        corpos.push(rota.request().postDataJSON());
      }
      await rota.continue();
    });
    await abaA.goto("/pessoas");
    const nome = `Duas Abas ${width}`;
    await abaA.getByLabel("Nome", { exact: true }).fill(nome);
    await abaA.getByLabel("E-mail do login").fill(`duas-abas-${width}@exemplo.test`);
    await abaA.getByRole("button", { name: "Cadastrar" }).click();
    await expect(abaA.getByText("Pessoa cadastrada.")).toBeVisible();
    await abaB.goto("/pessoas");
    await expect(abaB.getByLabel(`Papel de ${nome}`)).toHaveValue("comercial");

    // A outra aba troca o papel; esta aba continua vendo o papel anterior.
    await abaB.getByLabel(`Papel de ${nome}`).selectOption("diretora");
    await abaB.getByRole("button", { name: `Salvar ${nome}` }).click();
    await expect(abaB.getByText("Alteração salva.")).toBeVisible();

    // Salvar só o nome editado não pode regravar o papel anterior.
    await abaA.getByLabel(`Nome de duas-abas-${width}@exemplo.test`).fill(`${nome} Editado`);
    await abaA.getByRole("button", { name: `Salvar ${nome}` }).click();
    await expect(abaA.getByText("Alteração salva.")).toBeVisible();
    expect(corpos.at(-1)).toEqual({ nome: `${nome} Editado` });
    await abaA.reload();
    await expect(abaA.getByLabel(`Papel de ${nome} Editado`)).toHaveValue("diretora");

    // Desativar manda só o ativo, mesmo com a tela desatualizada.
    await abaB.reload();
    await abaB.getByLabel(`Papel de ${nome} Editado`).selectOption("processos");
    await abaB.getByRole("button", { name: `Salvar ${nome} Editado` }).click();
    await expect(abaB.getByText("Alteração salva.")).toBeVisible();
    await abaA.getByRole("button", { name: `Desativar ${nome} Editado` }).click();
    await expect(abaA.getByText(`${nome} Editado (desativada)`)).toBeVisible();
    expect(corpos.at(-1)).toEqual({ ativo: false });
    await expect(abaA.getByLabel(`Papel de ${nome} Editado`)).toHaveValue("processos");
    await contexto.close();
  });

  test(`alteração recusada volta a mostrar o servidor em ${width}px`, async ({ browser }) => {
    const contexto = await browser.newContext({
      baseURL: "http://127.0.0.1:3100",
      viewport: { width, height: width === 390 ? 844 : 900 },
      extraHTTPHeaders: { "cf-access-jwt-assertion": tokens().admin },
    });
    const page = await contexto.newPage();
    await page.goto("/pessoas");
    const nome = `Recusada ${width}`;
    const email = `recusada-${width}@exemplo.test`;
    await page.getByLabel("Nome", { exact: true }).fill(nome);
    await page.getByLabel("E-mail do login").fill(email);
    await page.getByRole("button", { name: "Cadastrar" }).click();
    await expect(page.getByText("Pessoa cadastrada.")).toBeVisible();

    await page.getByLabel(`E-mail de ${nome}`).fill("admin@exemplo.test");
    await page.getByLabel(`Papel de ${nome}`).selectOption("diretora");
    await page.getByRole("button", { name: `Salvar ${nome}` }).click();
    await expect(page.getByText("Já existe uma pessoa com esse e-mail.")).toBeVisible();
    await expect(page.getByLabel(`E-mail de ${nome}`)).toHaveValue(email);
    await expect(page.getByLabel(`Papel de ${nome}`)).toHaveValue("comercial");
    await contexto.close();
  });

  test(`quem não é administrador vê só o aviso em /pessoas em ${width}px`, async ({
    browser,
  }) => {
    const admin = await browser.newContext({
      baseURL: "http://127.0.0.1:3100",
      viewport: { width, height: width === 390 ? 844 : 900 },
      extraHTTPHeaders: { "cf-access-jwt-assertion": tokens().admin },
    });
    const paginaAdmin = await admin.newPage();
    await paginaAdmin.goto("/pessoas");
    await paginaAdmin.getByLabel("Nome", { exact: true }).fill(`Nao Admin ${width}`);
    await paginaAdmin.getByLabel("E-mail do login").fill(`nao-admin-${width}@exemplo.test`);
    await paginaAdmin.getByRole("button", { name: "Cadastrar" }).click();
    await expect(paginaAdmin.getByText("Pessoa cadastrada.")).toBeVisible();
    await admin.close();

    const contexto = await browser.newContext({
      baseURL: "http://127.0.0.1:3100",
      viewport: { width, height: width === 390 ? 844 : 900 },
      extraHTTPHeaders: {
        "cf-access-jwt-assertion": width === 390 ? tokens().naoAdmin390 : tokens().naoAdmin1280,
      },
    });
    const page = await contexto.newPage();
    await page.goto("/pessoas");
    await expect(page.getByText(/Só o administrador gerencia pessoas/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Cadastrar" })).toHaveCount(0);
    await expect(page.getByText("Equipe cadastrada")).toHaveCount(0);
    await expect(page.getByLabel("E-mail do login")).toHaveCount(0);
    await contexto.close();
  });

  test(`API fora do ar avisa e mantém as telas em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.route("**/api/eu", (rota) => rota.abort());
    await page.goto("/");
    await expect(page.getByText(/API fora do ar/)).toBeVisible();
    await expect(page.getByRole("link", { name: "BD Radar" })).toBeVisible();
  });
}
