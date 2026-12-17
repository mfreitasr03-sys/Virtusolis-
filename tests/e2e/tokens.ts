import { readFileSync } from "node:fs";
import type { APIRequestContext, Page } from "@playwright/test";

/** Tokens fictícios assinados pelo servidor de teste (servidor-e2e.mjs). */
export function tokens(): Record<string, string> {
  return JSON.parse(readFileSync("tests/e2e/.identidade-e2e.json", "utf8")) as Record<string, string>;
}

export async function entrarComo(page: Page, token: string) {
  await page.setExtraHTTPHeaders({ "cf-access-jwt-assertion": token });
}

/** Cadastra a equipe fictícia uma vez (repetir devolve e-mail repetido). */
export async function cadastrarEquipe(request: APIRequestContext) {
  const equipe: [string, string][] = [
    ["diretora", "diretora"], ["comercial", "comercial"], ["comercial2", "comercial"],
    ["procurement", "procurement"], ["processos", "processos"], ["estagiaria", "estagiaria"],
  ];
  for (const [nome, papel] of equipe) {
    await request.post("/api/pessoas", {
      headers: {
        "cf-access-jwt-assertion": tokens().admin,
        origin: "http://127.0.0.1:3100",
      },
      data: { nome: `Pessoa ${nome}`, email: `${nome}@exemplo.test`, papel },
    });
  }
}

/** Apaga (soft) os itens ativos para cada teste começar com lista vazia. */
export async function limparItens(request: APIRequestContext) {
  for (const tipo of ["rfqs", "oportunidades"]) {
    const resposta = await request.get(`/api/${tipo}`, {
      headers: { "cf-access-jwt-assertion": tokens().admin },
    });
    if (!resposta.ok()) throw new Error(`limpar ${tipo}: listar ${resposta.status}`);
    const corpo = (await resposta.json()) as { itens: { id: string; versao: number }[] };
    for (const item of corpo.itens) {
      const apagado = await request.delete(`/api/${tipo}/${item.id}`, {
        headers: {
          "cf-access-jwt-assertion": tokens().admin,
          origin: "http://127.0.0.1:3100",
        },
        data: { versao: item.versao },
      });
      if (!apagado.ok()) {
        throw new Error(`limpar ${tipo}: apagar ${apagado.status} ${await apagado.text()}`);
      }
    }
  }
}

/** Apaga (soft) mensagens e cards ativos para cada teste começar vazio. */
export async function limparWorkspace(request: APIRequestContext) {
  for (const canal of ["#geral-virtusolis", "#cotacoes-rfq", "#comex-importacao", "#bd-operadoras"]) {
    for (;;) {
      const resposta = await request.get(`/api/workspace?canal=${encodeURIComponent(canal)}`, {
        headers: { "cf-access-jwt-assertion": tokens().admin },
      });
      if (!resposta.ok()) throw new Error(`limpar workspace: listar ${resposta.status}`);
      const corpo = (await resposta.json()) as { itens: { id: string; versao: number }[] };
      if (corpo.itens.length === 0) break;
      for (const item of corpo.itens) {
        const apagado = await request.delete(`/api/workspace/${item.id}`, {
          headers: {
            "cf-access-jwt-assertion": tokens().admin,
            origin: "http://127.0.0.1:3100",
          },
          data: { versao: item.versao },
        });
        if (!apagado.ok()) {
          throw new Error(`limpar workspace: apagar ${apagado.status} ${await apagado.text()}`);
        }
      }
    }
  }
}
