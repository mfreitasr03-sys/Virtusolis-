import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste, emailDoTokenTeste } from "./sessao-teste";

/**
 * Procurement negado por padrão: só /api/eu, /api/cotacoes e os canais
 * #cotacoes-rfq e #comex-importacao do Workspace. Todo o resto é 403
 * sem dado, e os outros papéis não mudam.
 */

const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);

function gerarChave() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
  return {
    kid: "chave-teste",
    privateKey,
    publica: { kid: "chave-teste", kty: "RSA", n: jwk.n, e: jwk.e },
  };
}

function bancoLocal() {
  const banco = new DatabaseSync(":memory:");
  for (const arquivo of readdirSync("migrations").sort()) {
    banco.exec(readFileSync(`migrations/${arquivo}`, "utf8"));
  }
  return {
    banco,
    prepare(sql: string) {
      const comando = banco.prepare(sql);
      let valores: unknown[] = [];
      const stmt = {
        bind(...novos: unknown[]) {
          valores = novos;
          return stmt;
        },
        async first<T>() {
          return (comando.get(...(valores as never[])) as T) ?? null;
        },
        async all<T>() {
          return { results: comando.all(...(valores as never[])) as T[] };
        },
        async run() {
          const resultado = comando.run(...(valores as never[]));
          return { meta: { changes: Number(resultado.changes) } };
        },
      };
      return stmt;
    },
    async batch(statements: { run(): Promise<unknown> }[]) {
      const resultados = [];
      for (const stmt of statements) resultados.push(await stmt.run());
      return resultados;
    },
  };
}

type Corpo = Record<string, never>;

describe("procurement restrito", () => {
  let chave: ReturnType<typeof gerarChave>;
  let env: Record<string, unknown>;

  beforeEach(async () => {
    chave = gerarChave();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ keys: [chave.publica] }), { status: 200 })),
    );
    env = {
      DB: bancoLocal(),
      ACCESS_TEAM_DOMAIN: EQUIPE,
      ACCESS_AUD: AUD,
      PRIMEIRO_ADMIN_EMAIL: "admin@exemplo.test",
      TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres",
      ACCESS_CERTS_URL: `http://127.0.0.1:3101/certs?caso=${randomUUID()}`,
    };
    await pedir("/api/eu", { token: token("admin@exemplo.test") });
    for (const papel of ["comercial", "procurement"]) {
      await pedir("/api/pessoas", {
        metodo: "POST",
        token: token("admin@exemplo.test"),
        corpo: { nome: `Pessoa ${papel}`, email: `${papel}@exemplo.test`, papel },
      });
    }
  });

  afterEach(() => vi.unstubAllGlobals());

  function token(email: string): string {
    const agora = Math.floor(Date.now() / 1000);
    const codificar = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString("base64url");
    const corpo = `${codificar({ alg: "RS256", kid: chave.kid, typ: "JWT" })}.${codificar({
      iss: `https://${EQUIPE}`, aud: AUD, exp: agora + 3600, iat: agora, email,
    })}`;
    return `${corpo}.${createSign("RSA-SHA256").update(corpo).sign(chave.privateKey).toString("base64url")}`;
  }

  async function pedir(
    caminho: string,
    opcoes: { metodo?: string; token?: string; corpo?: unknown } = {},
  ) {
    const request = new Request(`https://sistema.exemplo.test${caminho}`, {
      method: opcoes.metodo ?? "GET",
      headers: {
        ...(opcoes.token ? { cookie: cookieSessaoTeste((env.DB as { banco: DatabaseSync }).banco, emailDoTokenTeste(opcoes.token), "admin@exemplo.test") } : {}),
        ...(opcoes.corpo !== undefined
          ? { "content-type": "application/json", origin: "https://sistema.exemplo.test" }
          : {}),
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    });
    const resposta = await worker.fetch(request, env as never);
    return { status: resposta.status, corpo: (await resposta.json()) as Corpo };
  }

  const procurement = () => token("procurement@exemplo.test");
  const comercial = () => token("comercial@exemplo.test");
  const canal = (nome: string) => `/api/workspace?canal=${encodeURIComponent(nome)}`;

  it("403 em toda rota fora da lista permitida, sem dado", async () => {
    const negadas: [string, string, unknown?][] = [
      ["GET", "/api/dashboard"],
      ["GET", "/api/radar"],
      ["GET", "/api/rfqs"],
      ["POST", "/api/rfqs", { conta: "X", titulo: "Y" }],
      ["GET", "/api/oportunidades"],
      ["GET", "/api/rfq/ia/estado"],
      ["POST", "/api/rfq/ia/ler", { texto: "x" }],
      ["POST", "/api/rfq/avaliar", {}],
      ["GET", "/api/cacador"],
      ["GET", "/api/gestao-90"],
      ["GET", "/api/pessoas"],
      ["GET", "/api/backup"],
      ["GET", "/api/rota-futura-qualquer"],
    ];
    for (const [metodo, caminho, corpo] of negadas) {
      const resposta = await pedir(caminho, { metodo, token: procurement(), corpo });
      expect(resposta.status, caminho).toBe(403);
      expect(Object.keys(resposta.corpo)).toEqual(["erro"]);
    }
    // Comercial continua igual nas rotas principais.
    for (const caminho of ["/api/dashboard", "/api/radar", "/api/rfqs", "/api/oportunidades", "/api/cacador"]) {
      expect((await pedir(caminho, { token: comercial() })).status, caminho).toBe(200);
    }
  });

  it("eu responde e cotações é acessível ao procurement", async () => {
    const eu = await pedir("/api/eu", { token: procurement() });
    expect(eu.status).toBe(200);
    expect(eu.corpo).toMatchObject({
      pessoa: { papel: "procurement", permissoes: { cacador: "nenhum", verContatos: false } },
    });
    expect((await pedir("/api/cotacoes", { token: procurement() })).status).toBe(200);
  });

  it("workspace só nos canais de Compras: ler, enviar e apagar o próprio", async () => {
    for (const nome of ["#cotacoes-rfq", "#comex-importacao"]) {
      expect((await pedir(canal(nome), { token: procurement() })).status, nome).toBe(200);
    }
    for (const nome of ["#geral-virtusolis", "#bd-operadoras"]) {
      const resposta = await pedir(canal(nome), { token: procurement() });
      expect(resposta.status, nome).toBe(403);
      expect(JSON.stringify(resposta.corpo)).not.toContain("itens");
      expect((await pedir(canal(nome), { token: comercial() })).status, nome).toBe(200);
    }

    const enviada = await pedir("/api/workspace", {
      metodo: "POST",
      token: procurement(),
      corpo: {
        chaveEnvio: randomUUID(), canal: "#cotacoes-rfq",
        tipo: "mensagem", texto: "Mensagem de Compras",
      },
    });
    expect(enviada.status).toBe(201);
    const item = (enviada.corpo as unknown as { item: { id: string; versao: number } }).item;

    const canalNegado = await pedir("/api/workspace", {
      metodo: "POST",
      token: procurement(),
      corpo: {
        chaveEnvio: randomUUID(), canal: "#geral-virtusolis",
        tipo: "mensagem", texto: "Não entra",
      },
    });
    expect(canalNegado.status).toBe(403);

    const card = await pedir("/api/workspace", {
      metodo: "POST",
      token: procurement(),
      corpo: {
        chaveEnvio: randomUUID(), canal: "#cotacoes-rfq",
        tipo: "card", origem: "dicas", campos: { tela: "/", dicas: [] },
      },
    });
    expect(card.status).toBe(403);

    // Item de canal negado não vaza nem pelo id.
    const doComercial = await pedir("/api/workspace", {
      metodo: "POST",
      token: comercial(),
      corpo: {
        chaveEnvio: randomUUID(), canal: "#geral-virtusolis",
        tipo: "mensagem", texto: "Segredo do canal geral",
      },
    });
    const idGeral = (doComercial.corpo as unknown as { item: { id: string; versao: number } }).item;
    const detalhe = await pedir(`/api/workspace/${idGeral.id}`, { token: procurement() });
    expect(detalhe.status).toBe(403);
    expect(JSON.stringify(detalhe.corpo)).not.toContain("Segredo");
    const apagarAlheio = await pedir(`/api/workspace/${idGeral.id}`, {
      metodo: "DELETE", token: procurement(), corpo: { versao: idGeral.versao },
    });
    expect(apagarAlheio.status).toBe(403);

    const apagada = await pedir(`/api/workspace/${item.id}`, {
      metodo: "DELETE", token: procurement(), corpo: { versao: item.versao },
    });
    expect(apagada.status).toBe(200);
  });
});
