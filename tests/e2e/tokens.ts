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
  for (const tipo of ["cotacoes", "rfqs", "oportunidades"]) {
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

/**
 * Importa a base de exemplo fictícia pela API, como o administrador faria
 * com a planilha: a base não vai mais nos arquivos publicados.
 */
export async function importarBaseExemplo(request: APIRequestContext) {
  const { readFileSync: ler } = await import("node:fs");
  const seed = JSON.parse(ler("src/data/seed.example.json", "utf8")) as {
    accounts: unknown[]; contacts: unknown[]; offers: unknown[];
  };
  const cabecalhos = {
    "cf-access-jwt-assertion": tokens().admin,
    origin: "http://127.0.0.1:3100",
  };
  const inicio = await request.post("/api/radar/importar/iniciar", {
    headers: cabecalhos, data: { totalPartes: 1 },
  });
  if (!inicio.ok()) throw new Error(`importar base exemplo: iniciar ${inicio.status}`);
  const { importacaoId } = (await inicio.json()) as { importacaoId: string };
  const parte = await request.post("/api/radar/importar/partes", {
    headers: cabecalhos,
    data: {
      importacaoId, numero: 0,
      bloco: {
        contas: seed.accounts,
        contatos: (seed.contacts as Record<string, unknown>[]).map((contato) => ({
          empresaNome: "Operadora Exemplo", ...contato,
        })),
        ofertas: seed.offers,
      },
    },
  });
  if (!parte.ok()) throw new Error(`importar base exemplo: parte ${parte.status}`);
  const conferencia = await request.post("/api/radar/importar/conferir", {
    headers: cabecalhos, data: { importacaoId },
  });
  if (!conferencia.ok()) throw new Error(`importar base exemplo: conferir ${conferencia.status}`);
  const confirmacao = await request.post("/api/radar/importar/confirmar", {
    // Base fictícia de teste: trocar a base anterior é a intenção aqui.
    headers: cabecalhos,
    data: { importacaoId, confirmacaoExtra: true, confirmacaoRemocao: true },
  });
  if (!confirmacao.ok()) throw new Error(`importar base exemplo: confirmar ${confirmacao.status}`);
}
