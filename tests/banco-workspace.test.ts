import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste, emailDoTokenTeste } from "./sessao-teste";

/**
 * Workspace compartilhado com D1 local de verdade (SQLite com as mesmas
 * migrations) e tokens fictícios por papel. Nomes e e-mails são fictícios.
 */

const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);
const PAPEIS = ["diretora", "comercial", "procurement", "processos", "estagiaria"] as const;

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
  banco.exec(readFileSync("migrations/0001_pessoas.sql", "utf8"));
  banco.exec(readFileSync("migrations/0002_rfqs_pipeline.sql", "utf8"));
  banco.exec(readFileSync("migrations/0003_workspace.sql", "utf8"));
  banco.exec(readFileSync("migrations/0004_backup.sql", "utf8"));
  banco.exec(readFileSync("migrations/0005_radar.sql", "utf8"));
  banco.exec(readFileSync("migrations/0006_vinculos_autor.sql", "utf8"));
  banco.exec(readFileSync("migrations/0011_cotacoes.sql", "utf8"));
  banco.exec(readFileSync("migrations/0012_cotacoes_mutacao.sql", "utf8"));
  for (const m of ["0013_auth_propria", "0014_auth_tabelas", "0015_tentativas_auth", "0016_totp", "0017_totp_correcoes"]) banco.exec(readFileSync(`migrations/${m}.sql`, "utf8"));
  // Conta fictícia ativa para o card do Radar, que agora leva só o id e
  // é montado pelo servidor a partir do banco.
  banco.prepare(
    "INSERT INTO radar_contas (id, nome, prioridade, ativo, dados, versao, atualizado_em) VALUES (?, ?, 'A', 1, ?, 1, ?)",
  ).run("conta-exemplo", "Conta Exemplo", JSON.stringify({
    id: "conta-exemplo", name: "Conta Exemplo", priority: "A",
    segment: "Operadoras", potential: "FPSO", helideck: null, coreFit: "nucleo",
    portal: { name: "Portal Exemplo", identified: true, confidence: "Alta", note: null },
  }), "2026-12-17T12:00:00.000Z");
  banco.prepare(
    "INSERT INTO radar_ofertas (conta_id, ativo, dados, versao, atualizado_em) VALUES (?, 1, ?, 1, ?)",
  ).run("conta-exemplo", JSON.stringify({
    accountId: "conta-exemplo", strongestFit: "Frictape",
    openingOffer: "Rede de exemplo", crossSell: "Wolf Safety",
    buyerContact: "Comprador Exemplo", specifierContact: "Especificador Exemplo",
    nextListAction: "Confirmar canal",
  }), "2026-12-17T12:00:00.000Z");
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
  };
}

type Corpo = Record<string, never>;

describe("Workspace compartilhado no banco", () => {
  let chave: ReturnType<typeof gerarChave>;
  let banco: ReturnType<typeof bancoLocal>;
  let env: Record<string, unknown>;

  beforeEach(async () => {
    chave = gerarChave();
    banco = bancoLocal();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ keys: [chave.publica] }), { status: 200 })),
    );
    env = {
      DB: banco,
      ACCESS_TEAM_DOMAIN: EQUIPE,
      ACCESS_AUD: AUD,
      PRIMEIRO_ADMIN_EMAIL: "admin@exemplo.test",
      TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres",
      ACCESS_CERTS_URL: `http://127.0.0.1:3101/certs?caso=${randomUUID()}`,
    };
    await pedir("/api/eu", { token: token("admin@exemplo.test") });
    for (const papel of PAPEIS) {
      await pedir("/api/pessoas", {
        metodo: "POST",
        token: token("admin@exemplo.test"),
        corpo: { nome: `Pessoa ${papel}`, email: `${papel}@exemplo.test`, papel },
      });
    }
    await pedir("/api/pessoas", {
      metodo: "POST",
      token: token("admin@exemplo.test"),
      corpo: { nome: "Comercial Dois", email: "comercial2@exemplo.test", papel: "comercial" },
    });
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
        ...(opcoes.token ? { cookie: cookieSessaoTeste(banco.banco, emailDoTokenTeste(opcoes.token), "admin@exemplo.test") } : {}),
        ...(opcoes.corpo !== undefined
          ? { "content-type": "application/json", origin: "https://sistema.exemplo.test" }
          : {}),
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    });
    const resposta = await worker.fetch(request, env as never);
    return { status: resposta.status, corpo: (await resposta.json()) as Corpo };
  }

  const como = (papel: string) => token(`${papel}@exemplo.test`);
  const canal = (nome = "#geral-virtusolis") => `/api/workspace?canal=${encodeURIComponent(nome)}`;

  async function enviarMensagem(papel = "comercial", extra: Record<string, unknown> = {}) {
    const resposta = await pedir("/api/workspace", {
      metodo: "POST",
      token: como(papel),
      corpo: {
        chaveEnvio: randomUUID(),
        canal: "#geral-virtusolis",
        tipo: "mensagem",
        texto: "Mensagem de exemplo",
        ...extra,
      },
    });
    expect(resposta.status).toBe(201);
    return (resposta.corpo as unknown as { item: Record<string, never> }).item;
  }

  async function enviarCard(
    origem: string,
    canalCard: string,
    campos: Record<string, unknown>,
    papel = "comercial",
    extra: Record<string, unknown> = {},
  ) {
    return pedir("/api/workspace", {
      metodo: "POST",
      token: como(papel),
      corpo: {
        chaveEnvio: randomUUID(),
        canal: canalCard,
        tipo: "card",
        origem,
        campos,
        ...extra,
      },
    });
  }

  const camposRadar = { contaId: "conta-exemplo" };
  const camposRfq = {
    conta: "PRIO", titulo: "Iluminação", referencia: "123", prazo: "04/01/2027",
    exclusiva: false, produtos: ["Wolf Safety"],
  };
  const camposTranslator = {
    produto: "Wolf Safety", conta: "PRIO", minuta: "Subject: exemplo\n\nDear team,",
  };
  const camposDicas = { tela: "/radar", dicas: ["radar-primeira-onda"] };

  it("equipe ativa fora do procurement vê as mesmas mensagens e cards, com autor do servidor", async () => {
    const mensagem = await enviarMensagem("comercial", { texto: "<b>olá</b>\nsegunda linha" });
    expect(mensagem).toMatchObject({ criadoPorNome: "Pessoa comercial", tipo: "mensagem" });
    const card = await enviarCard("radar", "#bd-operadoras", camposRadar, "processos");
    expect(card.status).toBe(201);
    for (const papel of [...PAPEIS.filter((p) => p !== "procurement"), "admin"]) {
      const lista = await pedir(canal(), { token: como(papel) });
      expect((lista.corpo as unknown as { itens: unknown[] }).itens).toHaveLength(1);
      const bd = await pedir(canal("#bd-operadoras"), { token: como(papel) });
      const itens = (bd.corpo as unknown as { itens: Record<string, never>[] }).itens;
      expect(itens).toHaveLength(1);
      expect(itens[0]).toMatchObject({ titulo: "Conta: Conta Exemplo", criadoPorNome: "Pessoa processos" });
    }
  });

  it("autor forjado e campo extra no topo são recusados", async () => {
    const forjado = await pedir("/api/workspace", {
      metodo: "POST",
      token: como("comercial"),
      corpo: {
        chaveEnvio: randomUUID(), canal: "#geral-virtusolis", tipo: "mensagem",
        texto: "oi", autor: "Pessoa diretora", criadoPorNome: "Forjado",
      },
    });
    expect(forjado.status).toBe(400);
    const lista = await pedir(canal(), { token: como("comercial") });
    expect((lista.corpo as unknown as { itens: unknown[] }).itens).toHaveLength(0);
  });

  it("card com campo extra de contato ou margem é recusado em cada origem", async () => {
    const casos: [string, string, Record<string, unknown>][] = [
      ["radar", "#bd-operadoras", camposRadar],
      ["rfq", "#cotacoes-rfq", camposRfq],
      ["translator", "#comex-importacao", camposTranslator],
      ["dicas", "#geral-virtusolis", camposDicas],
    ];
    for (const [origem, canalCard, campos] of casos) {
      for (const extra of [{ contato: "Pessoa Fictícia" }, { margem: "alta" }]) {
        const resposta = await enviarCard(origem, canalCard, { ...campos, ...extra });
        expect(resposta.status, `${origem} ${Object.keys(extra)[0]}`).toBe(400);
        expect(JSON.stringify(resposta.corpo)).toContain("Campo não permitido");
      }
      const ok = await enviarCard(origem, canalCard, campos);
      expect(ok.status, origem).toBe(201);
    }
  });

  it("minuta com margem e RFQ exclusiva são recusadas direto na API", async () => {
    const minuta = await enviarCard("translator", "#comex-importacao", {
      ...camposTranslator,
      minuta: "Please confirm our margin and discount.",
    });
    expect(minuta.status).toBe(422);
    const exclusiva = await enviarCard("rfq", "#cotacoes-rfq", {
      ...camposRfq, conta: "MODEC", exclusiva: true, produtos: ["Frictape"],
    });
    expect(exclusiva.status).toBe(422);
    const singleSource = await enviarCard("rfq", "#cotacoes-rfq", {
      ...camposRfq, conta: "MODEC", produtos: ["Frictape"],
    });
    expect(singleSource.status).toBe(422);
    const mista = await enviarCard("rfq", "#cotacoes-rfq", {
      ...camposRfq, conta: "MODEC", produtos: ["Frictape", "Wolf Safety"],
    });
    expect(mista.status).toBe(201);
    expect(JSON.stringify(mista.corpo)).not.toContain("Frictape,");
    expect(JSON.stringify(mista.corpo)).toContain("Frictape ficou fora");
  });

  it("dicas só aceita ids conhecidos do código, não texto livre", async () => {
    const livre = await enviarCard("dicas", "#geral-virtusolis", {
      tela: "/radar", dicas: ["texto livre inventado"],
    });
    expect(livre.status).toBe(400);
    const ok = await enviarCard("dicas", "#geral-virtusolis", camposDicas, "estagiaria");
    expect(ok.status).toBe(201);
    expect(JSON.stringify(ok.corpo)).toContain("primeira onda");
  });

  it("limites de mensagem e minuta avisam sem cortar", async () => {
    const longa = await pedir("/api/workspace", {
      metodo: "POST",
      token: como("comercial"),
      corpo: {
        chaveEnvio: randomUUID(), canal: "#geral-virtusolis", tipo: "mensagem",
        texto: "a".repeat(5001),
      },
    });
    expect(longa.status).toBe(413);
    expect(JSON.stringify(longa.corpo)).toContain("5000");
    const minutaLonga = await enviarCard("translator", "#comex-importacao", {
      ...camposTranslator, minuta: "a".repeat(20001),
    });
    expect(minutaLonga.status).toBe(413);
    expect(JSON.stringify(minutaLonga.corpo)).toContain("20000");
    const noLimite = await enviarMensagem("comercial", { texto: "a".repeat(5000) });
    expect(String(noLimite.texto)).toHaveLength(5000);
  });

  it("resposta perdida: mesmo conteúdo repete sem duplicar; mudado avisa e mantém o primeiro", async () => {
    const chaveEnvio = randomUUID();
    const primeira = await enviarMensagem("comercial", { chaveEnvio, texto: "primeiro texto" });
    const repetida = await pedir("/api/workspace", {
      metodo: "POST",
      token: como("comercial"),
      corpo: { chaveEnvio, canal: "#geral-virtusolis", tipo: "mensagem", texto: "primeiro texto" },
    });
    expect(repetida.status).toBe(200);
    expect(repetida.corpo).toMatchObject({ repetido: true });
    const mudada = await pedir("/api/workspace", {
      metodo: "POST",
      token: como("comercial"),
      corpo: { chaveEnvio, canal: "#geral-virtusolis", tipo: "mensagem", texto: "texto mudado" },
    });
    expect(mudada.status).toBe(409);
    expect(mudada.corpo).toMatchObject({ repetidoDiferente: true });
    expect(JSON.stringify(mudada.corpo)).toContain("primeiro texto");
    const lista = await pedir(canal(), { token: como("comercial") });
    const itens = (lista.corpo as unknown as { itens: Record<string, never>[] }).itens;
    expect(itens).toHaveLength(1);
    expect(itens[0].id).toBe(primeira.id);
  });

  it("chave repetida por outra pessoa recusa sem devolver o item", async () => {
    const chaveEnvio = randomUUID();
    await enviarMensagem("comercial", { chaveEnvio, texto: "segredo de exemplo" });
    const outra = await pedir("/api/workspace", {
      metodo: "POST",
      token: como("diretora"),
      corpo: { chaveEnvio, canal: "#geral-virtusolis", tipo: "mensagem", texto: "segredo de exemplo" },
    });
    expect(outra.status).toBe(409);
    expect(JSON.stringify(outra.corpo)).not.toContain("segredo de exemplo");
  });

  it("apagar e recuperar seguem o papel; apagado não vaza para quem não recupera", async () => {
    const mensagem = await enviarMensagem("comercial", { texto: "conteúdo apagado exemplo" });
    const card = await enviarCard("radar", "#bd-operadoras", camposRadar, "comercial");
    const cardItem = (card.corpo as unknown as { item: Record<string, never> }).item;

    const estagiaria = await pedir(`/api/workspace/${mensagem.id}`, {
      metodo: "DELETE", token: como("estagiaria"), corpo: { versao: mensagem.versao },
    });
    expect(estagiaria.status).toBe(403);
    const outroComercial = await pedir(`/api/workspace/${mensagem.id}`, {
      metodo: "DELETE", token: como("comercial2"), corpo: { versao: mensagem.versao },
    });
    expect(outroComercial.status).toBe(403);

    const apagada = await pedir(`/api/workspace/${mensagem.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: mensagem.versao },
    });
    expect(apagada.status).toBe(200);
    const apagadoCard = await pedir(`/api/workspace/${cardItem.id}`, {
      metodo: "DELETE", token: como("diretora"), corpo: { versao: cardItem.versao },
    });
    expect(apagadoCard.status).toBe(200);

    for (const papel of ["comercial", "procurement", "processos", "estagiaria"]) {
      const detalhe = await pedir(`/api/workspace/${mensagem.id}`, { token: como(papel) });
      expect(detalhe.status).toBe(papel === "procurement" ? 403 : 410);
      expect(JSON.stringify(detalhe.corpo)).not.toContain("conteúdo apagado exemplo");
      const lista = await pedir(canal(), { token: como(papel) });
      expect(JSON.stringify(lista.corpo)).not.toContain("conteúdo apagado exemplo");
      expect(lista.corpo).not.toHaveProperty("apagados");
    }
    const diretora = await pedir(canal(), { token: como("diretora") });
    expect(JSON.stringify(diretora.corpo)).toContain("conteúdo apagado exemplo");
    expect(JSON.stringify(diretora.corpo)).toContain("apagadoPorNome");

    const semRecuperar = await pedir(`/api/workspace/${mensagem.id}/restaurar`, {
      metodo: "POST", token: como("comercial"), corpo: {},
    });
    expect(semRecuperar.status).toBe(403);
    const recuperada = await pedir(`/api/workspace/${mensagem.id}/restaurar`, {
      metodo: "POST", token: como("diretora"), corpo: {},
    });
    expect(recuperada.status).toBe(200);
    const lista = await pedir(canal(), { token: como("estagiaria") });
    expect(JSON.stringify(lista.corpo)).toContain("conteúdo apagado exemplo");
  });

  it("mensagem não é editável", async () => {
    const mensagem = await enviarMensagem();
    const edicao = await pedir(`/api/workspace/${mensagem.id}`, {
      metodo: "PATCH", token: como("comercial"), corpo: { texto: "editada" },
    });
    expect(edicao.status).toBe(405);
  });

  it("histórico pagina de 50 em 50 com ordem estável entre chegada e exclusão", async () => {
    const ids: string[] = [];
    for (let i = 1; i <= 105; i++) {
      const item = await enviarMensagem("comercial", { texto: `histórico ${i}` });
      ids.push(String(item.id));
    }
    const primeira = await pedir(canal(), { token: como("comercial") });
    const pagina1 = primeira.corpo as unknown as {
      itens: Record<string, never>[]; temMais: boolean; proximoCursor: number;
    };
    expect(pagina1.itens).toHaveLength(50);
    expect(pagina1.temMais).toBe(true);
    expect(pagina1.itens[0].texto).toBe("histórico 105");

    // Chega item novo e um da próxima página é apagado entre as páginas.
    await enviarMensagem("comercial", { texto: "histórico 106" });
    const alvo = pagina1.proximoCursor;
    const segundaAntes = await pedir(`${canal()}&antes=${alvo}`, { token: como("comercial") });
    const pagina2Antes = segundaAntes.corpo as unknown as { itens: Record<string, never>[] };
    const apagarId = String(pagina2Antes.itens[10].id);
    await pedir(`/api/workspace/${apagarId}`, {
      metodo: "DELETE", token: como("diretora"), corpo: { versao: pagina2Antes.itens[10].versao },
    });

    const segunda = await pedir(`${canal()}&antes=${alvo}`, { token: como("comercial") });
    const pagina2 = segunda.corpo as unknown as {
      itens: Record<string, never>[]; temMais: boolean; proximoCursor: number;
    };
    expect(pagina2.itens).toHaveLength(50);
    expect(pagina2.itens.map((item) => item.id)).not.toContain(apagarId);
    const terceira = await pedir(`${canal()}&antes=${pagina2.proximoCursor}`, {
      token: como("comercial"),
    });
    const pagina3 = terceira.corpo as unknown as { itens: Record<string, never>[]; temMais: boolean };
    expect(pagina3.temMais).toBe(false);
    const todos = [...pagina1.itens, ...pagina2.itens, ...pagina3.itens].map((item) => item.id);
    expect(new Set(todos).size).toBe(todos.length);
    expect(todos).not.toContain(apagarId);
    expect(pagina3.itens[pagina3.itens.length - 1].texto).toBe("histórico 1");
  });

  it("tela de dicas herdada do protótipo é recusada com 400, não 500", async () => {
    for (const tela of ["constructor", "toString", "__proto__"]) {
      const resposta = await enviarCard("dicas", "#geral-virtusolis", {
        tela, dicas: ["radar-primeira-onda"],
      });
      expect(resposta.status, tela).toBe(400);
    }
  });

  it("translator só aceita produto da lista ou vazio e confere o título", async () => {
    const produtoMargem = await enviarCard("translator", "#comex-importacao", {
      ...camposTranslator, produto: "margem 30%",
    });
    expect(produtoMargem.status).toBe(400);
    const produtoFora = await enviarCard("translator", "#comex-importacao", {
      ...camposTranslator, produto: "Produto Inventado",
    });
    expect(produtoFora.status).toBe(400);
    const contaMargem = await enviarCard("translator", "#comex-importacao", {
      ...camposTranslator, conta: "margem 30%",
    });
    expect(contaMargem.status).toBe(422);
    const vazio = await enviarCard("translator", "#comex-importacao", {
      ...camposTranslator, produto: "",
    });
    expect(vazio.status).toBe(201);
    expect(JSON.stringify(vazio.corpo)).toContain("produto a confirmar");
    const lista = await pedir(canal("#comex-importacao"), { token: como("comercial") });
    expect(JSON.stringify(lista.corpo)).not.toContain("margem 30%");
  });

  it("apagados paginam de 50 em 50 sem deixar item inalcançável", async () => {
    const ids: string[] = [];
    for (let i = 1; i <= 60; i++) {
      const item = await enviarMensagem("comercial", { texto: `apagada ${i}` });
      ids.push(String(item.id));
      await pedir(`/api/workspace/${item.id}`, {
        metodo: "DELETE", token: como("diretora"), corpo: { versao: item.versao },
      });
    }
    const primeira = await pedir(canal(), { token: como("diretora") });
    const corpo1 = primeira.corpo as unknown as {
      apagados: Record<string, never>[]; apagadosTemMais: boolean; apagadosProximoCursor: string;
    };
    expect(corpo1.apagados).toHaveLength(50);
    expect(corpo1.apagadosTemMais).toBe(true);
    const segunda = await pedir(
      `${canal()}&apagadosAntes=${encodeURIComponent(corpo1.apagadosProximoCursor)}`,
      { token: como("diretora") },
    );
    const corpo2 = segunda.corpo as unknown as {
      apagados: Record<string, never>[]; apagadosTemMais: boolean;
    };
    expect(corpo2.apagados).toHaveLength(10);
    expect(corpo2.apagadosTemMais).toBe(false);
    const todos = [...corpo1.apagados, ...corpo2.apagados].map((item) => item.id);
    expect(new Set(todos).size).toBe(60);
    expect(new Set(todos)).toEqual(new Set(ids));
    const invalido = await pedir(`${canal()}&apagadosAntes=lixo`, { token: como("diretora") });
    expect(invalido.status).toBe(400);
  });

  it("atualizar desde o menor seq carregado traz novos e some com apagados", async () => {
    const itens: Record<string, never>[] = [];
    for (let i = 1; i <= 60; i++) {
      itens.push(await enviarMensagem("comercial", { texto: `desde ${i}` }));
    }
    const menorCarregado = Number(itens[10].seq);
    for (let i = 61; i <= 120; i++) {
      await enviarMensagem("comercial", { texto: `desde ${i}` });
    }
    await pedir(`/api/workspace/${itens[20].id}`, {
      metodo: "DELETE", token: como("diretora"), corpo: { versao: itens[20].versao },
    });
    const resposta = await pedir(`${canal()}&desde=${menorCarregado}`, {
      token: como("comercial"),
    });
    const corpo = resposta.corpo as unknown as {
      itens: Record<string, never>[]; temMais: boolean;
    };
    // 50 carregados (11..60) menos 1 apagado, mais 60 novos entre atualizações.
    expect(corpo.itens).toHaveLength(109);
    expect(corpo.itens[0].texto).toBe("desde 120");
    expect(corpo.itens.map((item) => item.id)).not.toContain(itens[20].id);
    expect(corpo.temMais).toBe(true);
    const invalido = await pedir(`${canal()}&desde=abc`, { token: como("comercial") });
    expect(invalido.status).toBe(400);
  });

  it("aviso de apagado concorda com mensagem e com card", async () => {
    const mensagem = await enviarMensagem("comercial", { texto: "para concordar" });
    await pedir(`/api/workspace/${mensagem.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: mensagem.versao },
    });
    const detalheMensagem = await pedir(`/api/workspace/${mensagem.id}`, {
      token: como("comercial"),
    });
    expect(JSON.stringify(detalheMensagem.corpo)).toContain("Esta mensagem foi apagada");
    const card = await enviarCard("radar", "#bd-operadoras", camposRadar);
    const cardItem = (card.corpo as unknown as { item: Record<string, never> }).item;
    await pedir(`/api/workspace/${cardItem.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: cardItem.versao },
    });
    const detalheCard = await pedir(`/api/workspace/${cardItem.id}`, {
      token: como("comercial"),
    });
    expect(JSON.stringify(detalheCard.corpo)).toContain("Este card foi apagado");
  });
});
