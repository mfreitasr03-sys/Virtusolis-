import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste, emailDoTokenTeste } from "./sessao-teste";
import {
  FONTES_FEED, deduplicarItens, lerGdelt, lerRss, montarItens,
} from "../src/domain/feedOffshore";

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title>Petrobras assina contrato de FPSO para Búzios</title>
<link>https://exemplo.test/fpso</link><pubDate>Wed, 31 Dec 2026 10:00:00 GMT</pubDate>
<description>texto integral que não pode ser guardado</description></item>
<item><title>Projeto onshore de refinaria terrestre avança</title>
<link>https://exemplo.test/onshore</link><pubDate>Wed, 31 Dec 2026 09:00:00 GMT</pubDate></item>
</channel></rss>`;

describe("feed offshore — domínio", () => {
  it("lê RSS só com título, link e data", () => {
    const itens = lerRss(RSS);
    expect(itens).toHaveLength(2);
    expect(itens[0]).toEqual({
      titulo: "Petrobras assina contrato de FPSO para Búzios",
      link: "https://exemplo.test/fpso",
      publicadoEm: "2026-12-31T10:00:00.000Z",
    });
    expect(JSON.stringify(itens)).not.toContain("texto integral");
  });

  it("classifica, pontua conta da base e tira onshore", () => {
    const fonte = FONTES_FEED.find((f) => f.id === "splash247")!;
    const itens = montarItens(fonte, lerRss(RSS), ["Petrobras"]);
    expect(itens).toHaveLength(1);
    expect(itens[0].categoria).toBe("contratos");
    expect(itens[0].contaCitada).toBe("Petrobras");
    expect(itens[0].relevancia).toBeGreaterThan(50);
  });

  it("ANP só entra com sinal offshore e deduplica entre portais", () => {
    const anp = FONTES_FEED.find((f) => f.id === "anp")!;
    const splash = FONTES_FEED.find((f) => f.id === "splash247")!;
    const brutos = [
      { titulo: "ANP autoriza produção no campo de Búzios", link: "https://exemplo.test/a", publicadoEm: null },
      { titulo: "Portaria administrativa interna publicada", link: "https://exemplo.test/b", publicadoEm: null },
    ];
    expect(montarItens(anp, brutos, [])).toHaveLength(1);
    const duplicados = deduplicarItens([
      ...montarItens(anp, [brutos[0]], []),
      ...montarItens(splash, [brutos[0]], []),
    ]);
    expect(duplicados).toHaveLength(1);
    expect(duplicados[0].tipoFonte).toBe("primaria");
  });

  it("lê GDELT e ignora formato inválido", () => {
    expect(lerGdelt({ articles: [{ title: "FPSO", url: "https://exemplo.test/g", seendate: "20261231T120000Z" }] }))
      .toEqual([{ titulo: "FPSO", link: "https://exemplo.test/g", publicadoEm: "2026-12-31T12:00:00.000Z" }]);
    expect(lerGdelt({})).toEqual([]);
    expect(lerGdelt(null)).toEqual([]);
  });
});

const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);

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
        bind(...novos: unknown[]) { valores = novos; return stmt; },
        async first<T>() { return (comando.get(...(valores as never[])) as T) ?? null; },
        async all<T>() { return { results: comando.all(...(valores as never[])) as T[] }; },
        async run() {
          const r = comando.run(...(valores as never[]));
          return { meta: { changes: Number(r.changes) } };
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

describe("feed offshore — API e papéis", () => {
  let env: Record<string, unknown>;
  let chave: { privateKey: import("node:crypto").KeyObject; publica: object };

  beforeEach(async () => {
    const par = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = par.publicKey.export({ format: "jwk" }) as { n: string; e: string };
    chave = { privateKey: par.privateKey, publica: { kid: "chave-teste", kty: "RSA", n: jwk.n, e: jwk.e } };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("gdeltproject")) {
        return new Response(JSON.stringify({ articles: [] }), { status: 200 });
      }
      if (String(url).includes("cloudflareaccess") || String(url).includes("127.0.0.1")) {
        return new Response(JSON.stringify({ keys: [chave.publica] }), { status: 200 });
      }
      return new Response(RSS, { status: 200 });
    }));
    env = {
      DB: bancoLocal(), ACCESS_TEAM_DOMAIN: EQUIPE, ACCESS_AUD: AUD,
      PRIMEIRO_ADMIN_EMAIL: "admin@exemplo.test",
      ACCESS_CERTS_URL: `http://127.0.0.1:3101/certs?caso=${randomUUID()}`,
    };
    await pedir("/api/eu", { token: token("admin@exemplo.test") });
    for (const papel of ["comercial", "procurement", "processos"]) {
      await pedir("/api/pessoas", {
        metodo: "POST", token: token("admin@exemplo.test"),
        corpo: { nome: `Pessoa ${papel}`, email: `${papel}@exemplo.test`, papel },
      });
    }
  });
  afterEach(() => vi.unstubAllGlobals());

  function token(email: string): string {
    const agora = Math.floor(Date.now() / 1000);
    const codificar = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const corpo = `${codificar({ alg: "RS256", kid: "chave-teste", typ: "JWT" })}.${codificar({
      iss: `https://${EQUIPE}`, aud: AUD, exp: agora + 3600, iat: agora, email,
    })}`;
    return `${corpo}.${createSign("RSA-SHA256").update(corpo).sign(chave.privateKey).toString("base64url")}`;
  }

  async function pedir(caminho: string, opcoes: { metodo?: string; token?: string; corpo?: unknown } = {}) {
    const request = new Request(`https://sistema.exemplo.test${caminho}`, {
      method: opcoes.metodo ?? "GET",
      headers: {
        ...(opcoes.token ? { cookie: cookieSessaoTeste((env.DB as { banco: DatabaseSync }).banco, emailDoTokenTeste(opcoes.token), "admin@exemplo.test") } : {}),
        ...(opcoes.corpo !== undefined ? { "content-type": "application/json", origin: "https://sistema.exemplo.test" } : {}),
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    });
    const resposta = await worker.fetch(request, env as never);
    return { status: resposta.status, corpo: await resposta.json() as Record<string, never> };
  }

  it("procurement e processos recebem 403 sem dado; comercial coleta, lê e salva", async () => {
    for (const papel of ["procurement", "processos"]) {
      const negado = await pedir("/api/feed-offshore", { token: token(`${papel}@exemplo.test`) });
      expect(negado.status).toBe(403);
      expect(JSON.stringify(negado.corpo)).not.toContain("FPSO");
    }
    const lista = await pedir("/api/feed-offshore", { token: token("comercial@exemplo.test") });
    expect(lista.status).toBe(200);
    const itens = (lista.corpo as unknown as { itens: { id: string; titulo: string }[] }).itens;
    expect(itens.length).toBeGreaterThan(0);
    expect(itens[0].titulo).toContain("FPSO");
    const salvo = await pedir("/api/feed-offshore/salvar", {
      metodo: "POST", token: token("comercial@exemplo.test"),
      corpo: { itemId: itens[0].id, salvo: true, sinal: true },
    });
    expect(salvo.status).toBe(200);
    const relista = await pedir("/api/feed-offshore", { token: token("comercial@exemplo.test") });
    const item = (relista.corpo as unknown as { itens: { salvo: boolean; sinal: boolean }[] }).itens[0];
    expect(item.salvo).toBe(true);
    expect(item.sinal).toBe(true);
  });
});
