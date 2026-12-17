import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, limparWorkspace, tokens } from "./tokens";

const WIDTHS = [1280, 390];

test.beforeEach(async ({ request }) => {
  await cadastrarEquipe(request);
  await limparWorkspace(request);
});

for (const width of WIDTHS) {
  test.describe(`Workspace compartilhado em ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    });

    test("duas pessoas veem a mesma mensagem, com autor conectado e HTML como texto", async ({ page, browser }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/workspace", { waitUntil: "networkidle" });
      await expect(page.getByText(/autor é a pessoa conectada/)).toBeVisible();
      await expect(page.getByLabel(/Autor/)).toHaveCount(0);
      await page.getByLabel(/Mensagem em/).fill(`<b>olá equipe ${width}</b>\nsegunda linha`);
      await page.getByRole("button", { name: "Enviar no canal" }).click();
      await expect(page.getByText(/Mensagem gravada em #geral-virtusolis/)).toBeVisible();
      const mensagem = page.locator("article.msg", { hasText: `olá equipe ${width}` });
      await expect(mensagem).toContainText("Pessoa comercial");
      await expect(mensagem).toContainText(`<b>olá equipe ${width}</b>`);
      await expect(mensagem.locator("b")).toHaveCount(0);

      const outro = await browser.newContext();
      const paginaDiretora = await outro.newPage();
      await paginaDiretora.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await entrarComo(paginaDiretora, tokens().diretora);
      await paginaDiretora.goto("/workspace", { waitUntil: "networkidle" });
      await expect(paginaDiretora.locator("article.msg", { hasText: `olá equipe ${width}` })).toBeVisible();

      // Atualizar traz o novo sem apagar o que está sendo digitado.
      await page.getByLabel(/Mensagem em/).fill("rascunho que fica");
      await paginaDiretora.getByLabel(/Mensagem em/).fill(`resposta da diretora ${width}`);
      await paginaDiretora.getByRole("button", { name: "Enviar no canal" }).click();
      await expect(paginaDiretora.getByText(/Mensagem gravada/)).toBeVisible();
      await page.getByRole("button", { name: "Atualizar" }).click();
      await expect(page.locator("article.msg", { hasText: `resposta da diretora ${width}` })).toBeVisible();
      await expect(page.getByLabel(/Mensagem em/)).toHaveValue("rascunho que fica");

      // Trocar de canal não apaga o rascunho de cada canal.
      await page.getByRole("button", { name: "#cotacoes-rfq" }).click();
      await expect(page.getByLabel(/Mensagem em/)).toHaveValue("");
      await page.getByRole("button", { name: "#geral-virtusolis" }).click();
      await expect(page.getByLabel(/Mensagem em/)).toHaveValue("rascunho que fica");
      await outro.close();
    });

    test("apagar confirma no card, aviso fica visível e diretora recupera; estagiária não apaga", async ({ page, browser }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/workspace", { waitUntil: "networkidle" });
      for (let i = 1; i <= 8; i++) {
        await page.getByLabel(/Mensagem em/).fill(`mensagem para apagar ${width} ${i}`);
        await page.getByRole("button", { name: "Enviar no canal" }).click();
        await expect(page.locator("article.msg", { hasText: `mensagem para apagar ${width} ${i}` })).toBeVisible();
      }
      const outro = await browser.newContext();
      const paginaEstagiaria = await outro.newPage();
      await entrarComo(paginaEstagiaria, tokens().estagiaria);
      await paginaEstagiaria.goto("/workspace", { waitUntil: "networkidle" });
      await expect(paginaEstagiaria.locator("article.msg", { hasText: `mensagem para apagar ${width} 8` })).toBeVisible();
      await expect(
        paginaEstagiaria.locator("article.msg", { hasText: `mensagem para apagar ${width} 8` })
          .getByRole("button", { name: "Apagar" }),
      ).toHaveCount(0);

      const ultima = page.locator("article.msg", { hasText: `mensagem para apagar ${width} 8` });
      await ultima.scrollIntoViewIfNeeded();
      await ultima.getByRole("button", { name: "Apagar" }).click();
      await expect(ultima.getByText("Apagar para toda a equipe?")).toBeVisible();
      await ultima.getByRole("button", { name: "Confirmar apagar" }).click();
      const aviso = page.locator(".aviso-lista", { hasText: /Mensagem apagado/ });
      await expect(aviso).toBeVisible();
      const caixa = await aviso.boundingBox();
      expect(caixa).not.toBeNull();
      expect(caixa!.y).toBeGreaterThanOrEqual(0);
      expect(caixa!.y + caixa!.height).toBeLessThanOrEqual(width === 390 ? 844 : 900);
      await expect(page.locator("article.msg", { hasText: `mensagem para apagar ${width} 8` })).toHaveCount(0);

      const paginaDiretora = await outro.newPage();
      await entrarComo(paginaDiretora, tokens().diretora);
      await paginaDiretora.goto("/workspace", { waitUntil: "networkidle" });
      await expect(paginaDiretora.getByText("Apagados em #geral-virtusolis")).toBeVisible();
      const apagada = paginaDiretora.locator("article.card", {
        hasText: `mensagem para apagar ${width} 8`,
      });
      await expect(apagada).toContainText("apagado por Pessoa comercial");
      await apagada.getByRole("button", { name: "Recuperar" }).click();
      await expect(paginaDiretora.locator(".aviso-lista", { hasText: /Mensagem recuperado/ })).toBeVisible();
      await expect(
        paginaDiretora.locator("article.msg", { hasText: `mensagem para apagar ${width} 8` }),
      ).toBeVisible();
      await outro.close();
    });

    test("resposta perdida: mesmo texto não duplica; texto mudado mantém o novo para decidir", async ({ page }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/workspace", { waitUntil: "networkidle" });
      let primeira = true;
      await page.route("**/api/workspace", async (route) => {
        if (route.request().method() === "POST" && primeira) {
          primeira = false;
          await route.fetch();
          await route.abort();
          return;
        }
        await route.continue();
      });
      await page.getByLabel(/Mensagem em/).fill(`resposta perdida ${width}`);
      await page.getByRole("button", { name: "Enviar no canal" }).click();
      await expect(page.getByText(/API fora do ar/)).toBeVisible();
      await expect(page.getByLabel(/Mensagem em/)).toHaveValue(`resposta perdida ${width}`);
      await page.getByRole("button", { name: "Enviar no canal" }).click();
      await expect(page.getByText(/Mensagem gravada/)).toBeVisible();
      await expect(page.locator("article.msg", { hasText: `resposta perdida ${width}` })).toHaveCount(1);

      // Segunda tentativa: grava, resposta se perde e o texto muda.
      primeira = true;
      await page.getByLabel(/Mensagem em/).fill(`primeiro texto ${width}`);
      await page.getByRole("button", { name: "Enviar no canal" }).click();
      await expect(page.getByText(/API fora do ar/)).toBeVisible();
      await page.getByLabel(/Mensagem em/).fill(`texto mudado ${width}`);
      await page.getByRole("button", { name: "Enviar no canal" }).click();
      await expect(page.getByText(/primeiro envio já tinha sido gravado/)).toBeVisible();
      await expect(page.locator("article.msg", { hasText: `primeiro texto ${width}` })).toBeVisible();
      await expect(page.getByLabel(/Mensagem em/)).toHaveValue(`texto mudado ${width}`);
      await page.getByRole("button", { name: "Enviar no canal" }).click();
      await expect(page.getByText(/Mensagem gravada/)).toBeVisible();
      await expect(page.locator("article.msg", { hasText: `texto mudado ${width}` })).toHaveCount(1);
    });

    test("trocar de canal durante o envio não muda o destino e o aviso diz o canal", async ({ page }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/workspace", { waitUntil: "networkidle" });
      await page.route("**/api/workspace", async (route) => {
        if (route.request().method() === "POST") {
          const resposta = await route.fetch();
          await new Promise((resolve) => setTimeout(resolve, 900));
          await route.fulfill({ response: resposta });
          return;
        }
        await route.continue();
      });
      await page.getByLabel(/Mensagem em/).fill(`destino fixo ${width}`);
      await page.getByRole("button", { name: "Enviar no canal" }).click();
      await page.getByRole("button", { name: "#bd-operadoras" }).click();
      await expect(page.getByText(/Mensagem gravada em #geral-virtusolis/)).toBeVisible();
      await expect(page.locator("article.msg", { hasText: `destino fixo ${width}` })).toHaveCount(0);
      await page.getByRole("button", { name: "#geral-virtusolis" }).click();
      await expect(page.locator("article.msg", { hasText: `destino fixo ${width}` })).toBeVisible();
    });

    test("lista carregando, com falha e vazia são estados diferentes; API fora mantém o digitado", async ({ page }) => {
      await entrarComo(page, tokens().comercial);
      await page.route("**/api/workspace?*", async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 900));
        await route.continue();
      });
      await page.goto("/workspace");
      await expect(page.getByText("Carregando o canal…")).toBeVisible();
      await expect(page.getByText(/Nenhuma mensagem ou card/)).toHaveCount(0);
      await expect(page.getByText(/Nenhuma mensagem ou card/)).toBeVisible();
      await page.unroute("**/api/workspace?*");

      await page.route("**/api/workspace?*", (route) => route.abort());
      await page.reload();
      await expect(page.getByText(/Não foi possível carregar o canal/)).toBeVisible();
      await expect(page.getByText(/Nenhuma mensagem ou card/)).toHaveCount(0);
      await page.unroute("**/api/workspace?*");
      await page.getByRole("button", { name: "Atualizar" }).click();
      await expect(page.getByText(/Nenhuma mensagem ou card/)).toBeVisible();

      await page.route("**/api/workspace", (route) =>
        route.request().method() === "POST" ? route.abort() : route.continue(),
      );
      await page.getByLabel(/Mensagem em/).fill("não grava no navegador");
      await page.getByRole("button", { name: "Enviar no canal" }).click();
      await expect(page.getByText(/API fora do ar.*Nada foi salvo neste navegador/)).toBeVisible();
      await expect(page.getByLabel(/Mensagem em/)).toHaveValue("não grava no navegador");
      await expect(page.locator("article.msg", { hasText: "não grava no navegador" })).toHaveCount(0);
    });

    test("compartilhamentos de RFQ, Translator e Dicas gravam cards no banco", async ({ page }) => {
      await entrarComo(page, tokens().comercial);
      await page.goto("/rfq", { waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill("PRIO");
      await page.getByLabel("Título da RFQ").fill(`Iluminação compartilhada ${width}`);
      await page.getByLabel(/Texto da RFQ/).fill("luminária de área classificada");
      await page.getByRole("button", { name: "Enviar para #cotacoes-rfq" }).click();
      await expect(page.getByText("Compartilhado em #cotacoes-rfq.")).toBeVisible();

      await page.goto("/tradutor", { waitUntil: "networkidle" });
      await page.getByLabel("Conta", { exact: true }).fill("PRIO");
      await page.getByLabel("Minuta EN editável").fill("Subject: exemplo\n\nDear team,\nlinha dois");
      await page.getByRole("button", { name: "Compartilhar em #comex-importacao" }).click();
      await expect(page.getByText("Compartilhado em #comex-importacao.")).toBeVisible();

      await page.goto("/radar", { waitUntil: "networkidle" });
      await page.getByRole("button", { name: /Dicas da tela/ }).click();
      await page.getByLabel("Compartilhar sugestões em").selectOption("#geral-virtusolis");
      await page.getByRole("button", { name: "Compartilhar no Workspace" }).click();
      await expect(page.getByText("Compartilhado em #geral-virtusolis.")).toBeVisible();

      await page.goto("/workspace", { waitUntil: "networkidle" });
      await expect(page.locator("article.card", { hasText: "Dicas da tela" })).toContainText("primeira onda");
      await page.getByRole("button", { name: "#cotacoes-rfq" }).click();
      await expect(
        page.locator("article.card", { hasText: `RFQ: Iluminação compartilhada ${width}` }),
      ).toContainText("Wolf Safety");
      await page.getByRole("button", { name: "#comex-importacao" }).click();
      const minuta = page.locator("article.card", { hasText: "Minuta fábrica: Wolf Safety — PRIO" });
      await expect(minuta).toContainText("Dear team,");
      await expect(minuta.locator("pre")).toContainText("linha dois");
      const textoMinuta = await minuta.locator("pre").textContent();
      expect(textoMinuta).toContain("Subject: exemplo\n\nDear team,\nlinha dois");
    });

    test("histórico com mais de 100 itens pagina sem repetir nem pular", async ({ page, request }) => {
      const headers = {
        "cf-access-jwt-assertion": tokens().comercial,
        origin: "http://127.0.0.1:3100",
      };
      for (let i = 1; i <= 105; i++) {
        const resposta = await request.post("/api/workspace", {
          headers,
          data: {
            chaveEnvio: `historico-${width}-${i}-${Date.now()}`,
            canal: "#geral-virtusolis",
            tipo: "mensagem",
            texto: `histórico ${width} ${i}`,
          },
        });
        expect(resposta.ok()).toBeTruthy();
      }
      await entrarComo(page, tokens().comercial);
      await page.goto("/workspace", { waitUntil: "networkidle" });
      await expect(page.locator("article.msg")).toHaveCount(50);
      await expect(page.locator("article.msg", { hasText: `histórico ${width} 105` })).toBeVisible();

      // Chegada e exclusão entre páginas não quebram a ordem.
      const nova = await request.post("/api/workspace", {
        headers,
        data: {
          chaveEnvio: `historico-${width}-106-${Date.now()}`,
          canal: "#geral-virtusolis",
          tipo: "mensagem",
          texto: `histórico ${width} 106`,
        },
      });
      expect(nova.ok()).toBeTruthy();
      const lista = await request.get(
        `/api/workspace?canal=${encodeURIComponent("#geral-virtusolis")}`,
        { headers: { "cf-access-jwt-assertion": tokens().diretora } },
      );
      const corpo = (await lista.json()) as { proximoCursor: number };
      const segunda = await request.get(
        `/api/workspace?canal=${encodeURIComponent("#geral-virtusolis")}&antes=${corpo.proximoCursor}`,
        { headers: { "cf-access-jwt-assertion": tokens().diretora } },
      );
      const pagina2 = (await segunda.json()) as { itens: { id: string; versao: number; texto: string }[] };
      const alvo = pagina2.itens[10];
      const apagada = await request.delete(`/api/workspace/${alvo.id}`, {
        headers: {
          "cf-access-jwt-assertion": tokens().diretora,
          origin: "http://127.0.0.1:3100",
        },
        data: { versao: alvo.versao },
      });
      expect(apagada.ok()).toBeTruthy();

      await page.getByRole("button", { name: "Carregar mensagens anteriores" }).click();
      await expect(page.locator("article.msg")).toHaveCount(100);
      await page.getByRole("button", { name: "Carregar mensagens anteriores" }).click();
      // 105 originais menos a apagada entre páginas; a 106 chegou depois da
      // primeira página e só entra ao atualizar, sem pular as antigas.
      await expect(page.locator("article.msg")).toHaveCount(104);
      await expect(page.locator("article.msg").filter({ has: page.getByText(`histórico ${width} 1`, { exact: true }) })).toBeVisible();
      await expect(page.locator("article.msg", { hasText: alvo.texto })).toHaveCount(0);
      const textos = await page.locator("article.msg").allTextContents();
      const historicos = textos.filter((texto) => texto.includes(`histórico ${width}`));
      expect(new Set(historicos).size).toBe(historicos.length);
    });
  });
}
