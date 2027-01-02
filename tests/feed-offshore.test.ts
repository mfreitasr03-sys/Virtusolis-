import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste, emailDoTokenTeste } from "./sessao-teste";
import {
  FONTES_FEED, deduplicarItens, lerGdelt, lerRss, montarItens, normalizarLink,
} from "../src/domain/feedOffshore";
import {
  confirmarRestauracao, exportarBackupCompartilhado, lerArquivoBackup,
  prepararRestauracao,
} from "../src/components/backupCompartilhado";

function rssItem(titulo: string, link: string, publicadoEm: Date): string {
  return `<item><title>${titulo}</title><link>${link}</link>` +
    `<pubDate>${publicadoEm.toUTCString()}</pubDate>` +
    `<description>texto integral que não pode ser guardado</description></item>`;
}
function rss(...itens: string[]): string {
  return `<?xml version="1.0"?><rss><channel>${itens.join("")}</channel></rss>`;
}
const AGORA = new Date();
const RSS_SPLASH = rss(
  rssItem("Petrobras assina contrato de FPSO para Búzios",
    "https://splash247.com/petrobras-fpso-buzios/", AGORA),
  rssItem("Projeto onshore de refinaria terrestre avança",
    "https://splash247.com/onshore/", AGORA),
);

describe("feed offshore — domínio", () => {
  it("lê RSS só com título, link e data", () => {
    const itens = lerRss(RSS_SPLASH);
    expect(itens).toHaveLength(2);
    expect(itens[0].titulo).toBe("Petrobras assina contrato de FPSO para Búzios");
    expect(itens[0].link).toBe("https://splash247.com/petrobras-fpso-buzios/");
    expect(JSON.stringify(itens)).not.toContain("texto integral");
  });

  it("classifica, pontua conta da base com fronteira de palavra e tira onshore", () => {
    const fonte = FONTES_FEED.find((f) => f.id === "splash247")!;
    const itens = montarItens(fonte, lerRss(RSS_SPLASH), ["Petrobras"]);
    expect(itens).toHaveLength(1);
    expect(itens[0].categoria).toBe("contratos");
    expect(itens[0].contaCitada).toBe("Petrobras");
    expect(itens[0].relevancia).toBeGreaterThan(50);
    const dentroDeOutra = montarItens(fonte, [{
      titulo: "Camposanto offshore recebe FPSO", link: "https://splash247.com/x/",
      publicadoEm: null,
    }], ["Campos"]);
    expect(dentroDeOutra[0].contaCitada).toBeNull();
    const palavraInteira = montarItens(fonte, [{
      titulo: "FPSO chega ao campo de Campos", link: "https://splash247.com/y/",
      publicadoEm: null,
    }], ["Campos"]);
    expect(palavraInteira[0].contaCitada).toBe("Campos");
  });

  it("ANP só entra com sinal offshore e deduplica entre portais", () => {
    const anp = FONTES_FEED.find((f) => f.id === "anp")!;
    const splash = FONTES_FEED.find((f) => f.id === "splash247")!;
    const titulo = "ANP autoriza produção no campo de Búzios";
    const brutosAnp = [
      { titulo, link: "https://www.gov.br/anp/noticias/buzios", publicadoEm: "2026-12-31T10:00:00.000Z" },
      { titulo: "Portaria administrativa interna publicada", link: "https://www.gov.br/anp/x", publicadoEm: null },
    ];
    expect(montarItens(anp, brutosAnp, [])).toHaveLength(1);
    const duplicados = deduplicarItens([
      ...montarItens(splash, [{ titulo, link: "https://splash247.com/buzios/", publicadoEm: "2026-12-31T11:00:00.000Z" }], []),
      ...montarItens(anp, [brutosAnp[0]], []),
    ]);
    expect(duplicados).toHaveLength(1);
    expect(duplicados[0].tipoFonte).toBe("primaria");
  });

  it("link fora do domínio da fonte não entra sob o selo dela", () => {
    const splash = FONTES_FEED.find((f) => f.id === "splash247")!;
    const anp = FONTES_FEED.find((f) => f.id === "anp")!;
    expect(montarItens(splash, [{
      titulo: "FPSO novo", link: "https://splash247.com.evil.test/fpso", publicadoEm: null,
    }], [])).toHaveLength(0);
    expect(montarItens(anp, [{
      titulo: "Produção offshore autorizada", link: "https://gov.br.evil.test/x", publicadoEm: null,
    }], [])).toHaveLength(0);
    expect(montarItens(anp, [{
      titulo: "Produção offshore autorizada", link: "https://www.gov.br/anp/x", publicadoEm: null,
    }], [])).toHaveLength(1);
  });

  it("mesmo título em outra data é notícia nova; URL normalizada ignora campanha", () => {
    const splash = FONTES_FEED.find((f) => f.id === "splash247")!;
    const itens = montarItens(splash, [
      { titulo: "FPSO chega a Búzios", link: "https://splash247.com/a/", publicadoEm: "2026-12-31T10:00:00.000Z" },
      { titulo: "FPSO chega a Búzios", link: "https://splash247.com/b/", publicadoEm: "2026-11-30T10:00:00.000Z" },
    ], []);
    expect(itens[0].chaveDedupe).not.toBe(itens[1].chaveDedupe);
    expect(deduplicarItens(itens)).toHaveLength(2);
    expect(normalizarLink("https://Splash247.com/a/?utm_source=x&id=1#topo"))
      .toBe("https://splash247.com/a?id=1");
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

type ResponderFonte = (url: string, init?: RequestInit) => Promise<Response> | Response;

describe("feed offshore — API e papéis", () => {
  let env: Record<string, unknown>;
  let chave: { privateKey: import("node:crypto").KeyObject; publica: object };
  let responderFonte: ResponderFonte;

  const banco = () => (env.DB as { banco: DatabaseSync }).banco;

  beforeEach(async () => {
    const par = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = par.publicKey.export({ format: "jwk" }) as { n: string; e: string };
    chave = { privateKey: par.privateKey, publica: { kid: "chave-teste", kty: "RSA", n: jwk.n, e: jwk.e } };
    responderFonte = (url) => {
      if (url.includes("gdeltproject")) {
        return new Response(JSON.stringify({ articles: [] }), { status: 200 });
      }
      if (url.includes("splash247")) return new Response(RSS_SPLASH, { status: 200 });
      return new Response(rss(), { status: 200 });
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("cloudflareaccess") || String(url).includes("127.0.0.1")) {
        return new Response(JSON.stringify({ keys: [chave.publica] }), { status: 200 });
      }
      return responderFonte(String(url), init);
    }));
    env = {
      DB: bancoLocal(), ACCESS_TEAM_DOMAIN: EQUIPE, ACCESS_AUD: AUD,
      PRIMEIRO_ADMIN_EMAIL: "admin@exemplo.test",
      TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres",
      ACCESS_CERTS_URL: `http://127.0.0.1:3101/certs?caso=${randomUUID()}`,
    };
    await pedir("/api/eu", { token: token("admin@exemplo.test") });
    for (const [nome, papel] of [
      ["comercial", "comercial"], ["comercial2", "comercial"],
      ["procurement", "procurement"], ["processos", "processos"],
      ["estagiaria", "estagiaria"],
    ]) {
      await pedir("/api/pessoas", {
        metodo: "POST", token: token("admin@exemplo.test"),
        corpo: { nome: `Pessoa ${nome}`, email: `${nome}@exemplo.test`, papel },
      });
    }
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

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
        ...(opcoes.token ? { cookie: cookieSessaoTeste(banco(), emailDoTokenTeste(opcoes.token), "admin@exemplo.test") } : {}),
        ...(opcoes.corpo !== undefined ? { "content-type": "application/json", origin: "https://sistema.exemplo.test" } : {}),
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    });
    const resposta = await worker.fetch(request, env as never);
    return { status: resposta.status, corpo: await resposta.json() as Record<string, never> };
  }

  const comercial = () => token("comercial@exemplo.test");
  type ItemResposta = {
    id: string; titulo: string; fonte: string; tipoFonte: string;
    salvo: boolean; sinal: boolean;
  };
  const itensDe = (corpo: Record<string, never>) =>
    (corpo as unknown as { itens: ItemResposta[] }).itens;
  const atualizar = (quem = comercial()) =>
    pedir("/api/feed-offshore/atualizar", { metodo: "POST", token: quem, corpo: {} });
  const liberarCooldown = () =>
    banco().prepare("UPDATE feed_coleta_estado SET ultima_coleta_em = NULL").run();

  it("procurement, processos e estagiária recebem 403 sem dado, inclusive na coleta", async () => {
    for (const papel of ["procurement", "processos", "estagiaria"]) {
      const negado = await pedir("/api/feed-offshore", { token: token(`${papel}@exemplo.test`) });
      expect(negado.status).toBe(403);
      expect(JSON.stringify(negado.corpo)).not.toContain("FPSO");
      const coleta = await atualizar(token(`${papel}@exemplo.test`));
      expect(coleta.status).toBe(403);
      expect(JSON.stringify(coleta.corpo)).not.toContain("FPSO");
    }
    const lista = await pedir("/api/feed-offshore", { token: comercial() });
    expect(lista.status).toBe(200);
    expect(itensDe(lista.corpo).length).toBeGreaterThan(0);
    expect(itensDe(lista.corpo)[0].titulo).toContain("FPSO");
  });

  it("salvo e sinal são por pessoa, sem vazar para outra", async () => {
    const lista = await pedir("/api/feed-offshore", { token: comercial() });
    const item = itensDe(lista.corpo)[0];
    const salvo = await pedir("/api/feed-offshore/salvar", {
      metodo: "POST", token: comercial(),
      corpo: { itemId: item.id, salvo: true, sinal: true },
    });
    expect(salvo.status).toBe(200);
    const minha = await pedir("/api/feed-offshore", { token: comercial() });
    expect(itensDe(minha.corpo)[0].salvo).toBe(true);
    expect(itensDe(minha.corpo)[0].sinal).toBe(true);
    const outra = await pedir("/api/feed-offshore", { token: token("comercial2@exemplo.test") });
    const mesmo = itensDe(outra.corpo).find((i) => i.id === item.id)!;
    expect(mesmo.salvo).toBe(false);
    expect(mesmo.sinal).toBe(false);
  });

  it("fonte com 500, redirect estranho e resposta gigante falha isolada", async () => {
    responderFonte = (url) => {
      if (url.includes("gov.br")) {
        return new Response(rss(rssItem(
          "ANP autoriza produção offshore em Búzios",
          "https://www.gov.br/anp/noticias/buzios", AGORA)), { status: 200 });
      }
      if (url.includes("splash247")) {
        return new Response(null, {
          status: 302, headers: { location: "https://evil.test/feed" },
        });
      }
      if (url.includes("offshore-energy")) {
        return new Response("x".repeat(1_100_000), { status: 200 });
      }
      return new Response("erro", { status: 500 });
    };
    const coleta = await atualizar();
    expect(coleta.status).toBe(200);
    const erros = (coleta.corpo as unknown as { erros: string[] }).erros;
    expect(erros).toHaveLength(3);
    expect(erros.join(" ")).toContain("host fora da fonte");
    expect(erros.join(" ")).toContain("teto");
    expect(erros.join(" ")).toContain("HTTP 500");
    const lista = await pedir("/api/feed-offshore", { token: comercial() });
    expect(lista.status).toBe(200);
    expect(itensDe(lista.corpo).map((i) => i.fonte)).toEqual(["ANP"]);
  });

  it("fonte lenta estoura o prazo e não trava a coleta nem o GET", async () => {
    responderFonte = (url, init) => {
      if (url.includes("gdeltproject")) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("abortado")));
        });
      }
      if (url.includes("splash247")) return new Response(RSS_SPLASH, { status: 200 });
      return new Response(rss(), { status: 200 });
    };
    vi.useFakeTimers();
    const promessa = atualizar();
    let resolvida = false;
    void promessa.then(() => { resolvida = true; });
    for (let passo = 0; passo < 30 && !resolvida; passo++) {
      await vi.advanceTimersByTimeAsync(1_000);
    }
    const coleta = await promessa;
    vi.useRealTimers();
    expect(coleta.status).toBe(200);
    expect((coleta.corpo as unknown as { erros: string[] }).erros.join(" "))
      .toContain("tempo esgotado");
    const lista = await pedir("/api/feed-offshore", { token: comercial() });
    expect(itensDe(lista.corpo).length).toBeGreaterThan(0);
    // Timers falsos + banco real: sob carga da CI passa dos 5s padrão.
  }, 20_000);

  it("coleta manual tem cooldown e trava de coleta em andamento", async () => {
    expect((await atualizar()).status).toBe(200);
    const repetida = await atualizar();
    expect(repetida.status).toBe(429);
    expect(JSON.stringify(repetida.corpo)).toContain("Aguarde");
    liberarCooldown();
    banco().prepare(
      "UPDATE feed_coleta_estado SET em_andamento_desde = ?",
    ).run(new Date().toISOString());
    const travada = await atualizar();
    expect(travada.status).toBe(409);
    // Trava vencida (coleta interrompida) não bloqueia para sempre.
    banco().prepare(
      "UPDATE feed_coleta_estado SET em_andamento_desde = ?",
    ).run(new Date(Date.now() - 10 * 60 * 1000).toISOString());
    expect((await atualizar()).status).toBe(200);
  });

  it("primária tardia atualiza a mesma linha e mantém o salvo", async () => {
    banco().prepare(
      `INSERT INTO radar_contas (id, nome, prioridade, ativo, dados, versao, atualizado_em)
       VALUES ('petrobras', 'Petrobras', 'A', 1, '{}', 1, ?)`,
    ).run(new Date().toISOString());
    expect((await atualizar()).status).toBe(200);
    const antes = itensDe((await pedir("/api/feed-offshore", { token: comercial() })).corpo);
    expect(antes).toHaveLength(1);
    await pedir("/api/feed-offshore/salvar", {
      metodo: "POST", token: comercial(),
      corpo: { itemId: antes[0].id, salvo: true, sinal: false },
    });
    responderFonte = (url) => {
      if (url.includes("gov.br")) {
        return new Response(rss(rssItem(
          "Petrobras assina contrato de FPSO para Búzios",
          "https://www.gov.br/anp/noticias/fpso-buzios", AGORA)), { status: 200 });
      }
      if (url.includes("gdeltproject")) {
        return new Response(JSON.stringify({ articles: [] }), { status: 200 });
      }
      return new Response(rss(), { status: 200 });
    };
    liberarCooldown();
    expect((await atualizar()).status).toBe(200);
    const depois = itensDe((await pedir("/api/feed-offshore", { token: comercial() })).corpo);
    expect(depois).toHaveLength(1);
    expect(depois[0].id).toBe(antes[0].id);
    expect(depois[0].fonte).toBe("ANP");
    expect(depois[0].tipoFonte).toBe("primaria");
    expect(depois[0].salvo).toBe(true);
  });

  it("mesmo título fora da janela reentra como item novo", async () => {
    expect((await atualizar()).status).toBe(200);
    const antigo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    responderFonte = (url) => {
      if (url.includes("splash247")) {
        return new Response(rss(rssItem(
          "Petrobras assina contrato de FPSO para Búzios",
          "https://splash247.com/petrobras-fpso-buzios-antigo/", antigo)), { status: 200 });
      }
      if (url.includes("gdeltproject")) {
        return new Response(JSON.stringify({ articles: [] }), { status: 200 });
      }
      return new Response(rss(), { status: 200 });
    };
    liberarCooldown();
    expect((await atualizar()).status).toBe(200);
    const lista = await pedir("/api/feed-offshore", { token: comercial() });
    expect(itensDe(lista.corpo)).toHaveLength(2);
  });

  it("retenção apaga velho não salvo e item novo entra mesmo com antigos relevantes", async () => {
    const inserir = banco().prepare(
      `INSERT INTO feed_itens (id, chave_dedupe, titulo_norm, link_norm, titulo, link,
         fonte_id, fonte, tipo_fonte, categoria, relevancia, publicado_em, coletado_em)
       VALUES (?, ?, ?, ?, ?, ?, 'splash247', 'Splash247', 'imprensa', 'internacional', ?, ?, ?)`,
    );
    const dia = 24 * 60 * 60 * 1000;
    const iso = (ms: number) => new Date(ms).toISOString();
    for (let i = 0; i < 160; i++) {
      inserir.run(`antigo-${i}`, `antigo ${i}|x`, `antigo ${i}`,
        `https://splash247.com/antigo-${i}`, `Contrato FPSO antigo ${i}`,
        `https://splash247.com/antigo-${i}`, 100,
        iso(Date.now() - 60 * dia), iso(Date.now() - 60 * dia));
    }
    inserir.run("novo", "novo|x", "novo", "https://splash247.com/novo",
      "Notícia offshore nova", "https://splash247.com/novo", 0,
      iso(Date.now()), iso(Date.now()));
    inserir.run("velho", "velho|x", "velho", "https://splash247.com/velho",
      "Notícia velha sem salvo", "https://splash247.com/velho", 0,
      iso(Date.now() - 100 * dia), iso(Date.now() - 100 * dia));
    inserir.run("velho-salvo", "velho salvo|x", "velho salvo",
      "https://splash247.com/velho-salvo", "Notícia velha salva",
      "https://splash247.com/velho-salvo", 0,
      iso(Date.now() - 100 * dia), iso(Date.now() - 100 * dia));
    const pessoa = banco().prepare(
      "SELECT id FROM pessoas WHERE email = 'comercial@exemplo.test'",
    ).get() as { id: string };
    banco().prepare(
      "INSERT INTO feed_salvos (pessoa_id, item_id, salvo, sinal, atualizado_em) VALUES (?, 'velho-salvo', 1, 0, ?)",
    ).run(pessoa.id, iso(Date.now()));
    responderFonte = (url) => url.includes("gdeltproject")
      ? new Response(JSON.stringify({ articles: [] }), { status: 200 })
      : new Response(rss(), { status: 200 });
    expect((await atualizar()).status).toBe(200);
    const restantes = banco().prepare("SELECT id FROM feed_itens WHERE id LIKE 'velho%'")
      .all() as { id: string }[];
    expect(restantes.map((r) => r.id)).toEqual(["velho-salvo"]);
    const lista = await pedir("/api/feed-offshore", { token: comercial() });
    expect(itensDe(lista.corpo).some((i) => i.id === "novo")).toBe(true);
  });

  it("cron só coleta no trigger do feed", async () => {
    await worker.scheduled({ cron: "0 0 * * *" }, env as never);
    expect(banco().prepare("SELECT COUNT(*) AS total FROM feed_itens").get())
      .toEqual({ total: 0 });
    await worker.scheduled({ cron: "*/30 * * * *" }, env as never);
    const total = banco().prepare("SELECT COUNT(*) AS total FROM feed_itens").get() as { total: number };
    expect(total.total).toBeGreaterThan(0);
  });

  it("backup v6 inclui feed e restaura itens e salvos; v4 continua legível", async () => {
    const lista = await pedir("/api/feed-offshore", { token: comercial() });
    const item = itensDe(lista.corpo)[0];
    await pedir("/api/feed-offshore/salvar", {
      metodo: "POST", token: comercial(),
      corpo: { itemId: item.id, salvo: true, sinal: true },
    });
    const pedirAdmin = (caminho: string, metodo = "GET", corpo?: Record<string, unknown>) =>
      pedir(caminho, { metodo, token: token("admin@exemplo.test"), corpo });
    const exportado = await exportarBackupCompartilhado(pedirAdmin as never);
    if (!exportado.ok) throw new Error(exportado.aviso);
    expect(exportado.arquivo.versao).toBe(6);
    expect(exportado.arquivo.dados.feedItens.length).toBeGreaterThan(0);
    expect(exportado.arquivo.dados.feedSalvos).toHaveLength(1);
    banco().exec("DELETE FROM feed_salvos; DELETE FROM feed_itens;");
    const preparada = await prepararRestauracao(exportado.arquivo, () => {}, pedirAdmin as never);
    if (!("restauracaoId" in preparada)) throw new Error(preparada.aviso);
    expect(preparada.conferencia.totais.feedItens.novos).toBeGreaterThan(0);
    expect(preparada.conferencia.totais.feedSalvos.novos).toBe(1);
    const confirmada = await confirmarRestauracao(
      preparada.restauracaoId, false, pedirAdmin as never);
    expect(confirmada.ok).toBe(true);
    const relista = await pedir("/api/feed-offshore", { token: comercial() });
    const restaurado = itensDe(relista.corpo).find((i) => i.id === item.id)!;
    expect(restaurado.salvo).toBe(true);
    expect(restaurado.sinal).toBe(true);
    const antigo = lerArquivoBackup(JSON.stringify({
      sistema: "virtusolis-ai-hub", versao: 4, exportadoEm: "", dados: {},
    }));
    expect("aviso" in antigo).toBe(false);
  });
});
