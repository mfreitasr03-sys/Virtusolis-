import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste } from "./sessao-teste";

const ADMIN = "admin@exemplo.test";
let respostaLlm: unknown;

function criarAmbiente() {
  const banco = new DatabaseSync(":memory:");
  for (const arquivo of readdirSync("migrations").sort()) {
    banco.exec(readFileSync(`migrations/${arquivo}`, "utf8"));
  }
  const db = {
    prepare(sql: string) {
      const comando = banco.prepare(sql);
      let valores: unknown[] = [];
      const stmt = {
        bind(...novos: unknown[]) { valores = novos; return stmt; },
        async first<T>() { return (comando.get(...(valores as never[])) as T) ?? null; },
        async all<T>() { return { results: comando.all(...(valores as never[])) as T[] }; },
        async run() {
          const r = comando.run(...(valores as never[]));
          return { meta: { changes: Number(r.changes) } };
        },
        executar() {
          const r = comando.run(...(valores as never[]));
          return { meta: { changes: Number(r.changes) } };
        },
      };
      return stmt;
    },
    async batch(statements: { executar(): unknown }[]) {
      banco.exec("BEGIN");
      try {
        const r = statements.map((s) => s.executar());
        banco.exec("COMMIT");
        return r;
      } catch (e) { banco.exec("ROLLBACK"); throw e; }
    },
  };
  const env = {
    DB: db,
    ACCESS_TEAM_DOMAIN: "equipe-exemplo.cloudflareaccess.com",
    ACCESS_AUD: "0123456789abcdef".repeat(4),
    PRIMEIRO_ADMIN_EMAIL: ADMIN,
    TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres",
    ACCESS_CERTS_URL: `http://127.0.0.1:3101/certs?caso=${randomUUID()}`,
    AI: {
      run: async (modelo: string, entrada: Record<string, unknown>) => {
        if (modelo.includes("bge")) {
          const textos = entrada.text as string[];
          return { data: textos.map(() => [1, 0, 0]) };
        }
        return { response: respostaLlm, usage: { neurons: 10 } };
      },
    },
  };
  async function pedir(caminho: string, email: string, corpo?: unknown) {
    const r = await worker.fetch(new Request(`https://sistema.exemplo.test${caminho}`, {
      method: corpo === undefined ? "GET" : "POST",
      headers: {
        cookie: cookieSessaoTeste(banco, email, ADMIN),
        ...(corpo !== undefined
          ? { "content-type": "application/json", origin: "https://sistema.exemplo.test" }
          : {}),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    }), env as never);
    return { status: r.status, corpo: await r.json() as Record<string, never> };
  }
  return { banco, pedir };
}

const documento = {
  produto: "Perimeter Net", titulo: "Folheto Perimeter Net", revisao: "não informada",
  dataDoc: "não informada", classificacao: "publico", fonte: "frictape.com",
  pdfBase64: Buffer.from("%PDF-1.4 ficticio").toString("base64"),
  paginas: [{ pagina: 2, texto: "The Perimeter Net safety net is made of high tenacity rope material for helideck perimeter protection, certified for 10 years." }],
};

describe("especialista frictape", () => {
  let ambiente: ReturnType<typeof criarAmbiente>;
  beforeEach(async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ keys: [] }), { status: 200 })));
    ambiente = criarAmbiente();
    await ambiente.pedir("/api/eu", ADMIN);
    for (const papel of ["diretora", "comercial", "procurement", "processos", "estagiaria"]) {
      await ambiente.pedir("/api/pessoas", ADMIN,
        { nome: papel, email: `${papel}@exemplo.test`, papel });
    }
  });

  it("acesso por papel: procurement entra, processos e estagiária não", async () => {
    for (const papel of ["diretora", "comercial", "procurement"]) {
      const r = await ambiente.pedir("/api/especialista-frictape", `${papel}@exemplo.test`);
      expect(r.status).toBe(200);
      expect(r.corpo.avisoBase).toBe("Base atual: apenas documentação pública");
    }
    for (const papel of ["processos", "estagiaria"]) {
      const r = await ambiente.pedir("/api/especialista-frictape", `${papel}@exemplo.test`);
      expect(r.status).toBe(403);
      expect(JSON.stringify(r.corpo)).not.toContain("documentos");
    }
    const envio = await ambiente.pedir(
      "/api/especialista-frictape/documentos", "comercial@exemplo.test", documento);
    expect(envio.status).toBe(403);
  });

  it("responde com citação de documento, revisão e página", async () => {
    const envio = await ambiente.pedir(
      "/api/especialista-frictape/documentos", ADMIN, documento);
    expect(envio.status).toBe(201);
    respostaLlm = {
      resposta: "A rede é de corda de alta tenacidade.",
      citacoes: [{ documentoId: envio.corpo.id, pagina: 2 }],
    };
    const r = await ambiente.pedir("/api/especialista-frictape/perguntar",
      "procurement@exemplo.test",
      { pergunta: "Qual o material da Perimeter Net?", produto: "" });
    expect(r.status).toBe(200);
    expect(r.corpo.resposta).toContain("Folheto Perimeter Net");
    expect(r.corpo.resposta).toContain("revisão não informada");
    expect(r.corpo.resposta).toContain("página 2");
    // Aviso em toda resposta, mesmo sem palavra de segurança na pergunta.
    expect(r.corpo.resposta).toContain("confirmação da Frictape");
  });

  it("número que não aparece no trecho citado vira recusa", async () => {
    const envio = await ambiente.pedir(
      "/api/especialista-frictape/documentos", ADMIN, documento);
    respostaLlm = {
      resposta: "A rede suporta 500 kg.",
      citacoes: [{ documentoId: envio.corpo.id, pagina: 2 }],
    };
    const inventado = await ambiente.pedir("/api/especialista-frictape/perguntar",
      ADMIN, { pergunta: "Qual a carga da Perimeter Net?", produto: "" });
    expect(inventado.corpo.resposta).toContain("Não encontrei isso na documentação");
    expect(inventado.corpo.resposta).toContain("confirmação da Frictape");

    respostaLlm = {
      resposta: "A certificação citada é de 10 anos.",
      citacoes: [{ documentoId: envio.corpo.id, pagina: 2 }],
    };
    const comFonte = await ambiente.pedir("/api/especialista-frictape/perguntar",
      ADMIN, { pergunta: "Por quantos anos a Perimeter Net é certificada?", produto: "" });
    expect(comFonte.corpo.resposta).toContain("10 anos");
    expect(comFonte.corpo.resposta).toContain("confirmação da Frictape");
  });

  it("recusa sem fonte e registra a pergunta sem resposta", async () => {
    const r = await ambiente.pedir("/api/especialista-frictape/perguntar",
      "comercial@exemplo.test",
      { pergunta: "Qual a carga da Landing Net?", produto: "" });
    expect(r.corpo.resposta).toContain("Não encontrei isso na documentação");
    const linhas = ambiente.banco.prepare(
      "SELECT motivo FROM frictape_perguntas_sem_resposta",
    ).all() as { motivo: string }[];
    expect(linhas).toHaveLength(1);
  });

  it("citação inventada vira recusa, ambiguidade pede produto e segurança exige Frictape", async () => {
    const envio = await ambiente.pedir(
      "/api/especialista-frictape/documentos", ADMIN, documento);
    respostaLlm = {
      resposta: "Inventado.", citacoes: [{ documentoId: "outro", pagina: 9 }],
    };
    const inventada = await ambiente.pedir("/api/especialista-frictape/perguntar",
      ADMIN, { pergunta: "Material da Perimeter Net?", produto: "" });
    expect(inventada.corpo.resposta).toContain("Não encontrei isso na documentação");

    const ambigua = await ambiente.pedir("/api/especialista-frictape/perguntar",
      ADMIN, { pergunta: "Qual o material da rede?", produto: "" });
    expect(ambigua.corpo.precisaProduto).toBe(true);

    respostaLlm = {
      resposta: "O folheto descreve a rede.",
      citacoes: [{ documentoId: envio.corpo.id, pagina: 2 }],
    };
    const seguranca = await ambiente.pedir("/api/especialista-frictape/perguntar",
      ADMIN, { pergunta: "A Perimeter Net com dano pode usar?", produto: "" });
    expect(seguranca.corpo.resposta).toContain("confirmação da Frictape");
  });
});
