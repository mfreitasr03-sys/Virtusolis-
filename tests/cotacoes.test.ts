import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste, emailDoTokenTeste } from "./sessao-teste";
import { cotacaoVencida, validadeCotacaoVencida } from "../src/domain/cotacoes";

/**
 * Cotações: cópia da origem sem texto bruto nem valor/probabilidade,
 * papéis por lado, transições com motivo e campos obrigatórios,
 * histórico, ordenação pela data limite e apagar recuperável.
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
          return stmt.executar();
        },
        executar() {
          const resultado = comando.run(...(valores as never[]));
          return { meta: { changes: Number(resultado.changes) } };
        },
      };
      return stmt;
    },
    // Como o batch do D1: transação, tudo ou nada.
    async batch(statements: { executar(): { meta: { changes: number } } }[]) {
      banco.exec("BEGIN");
      try {
        const resultados = statements.map((stmt) => stmt.executar());
        banco.exec("COMMIT");
        return resultados;
      } catch (problema) {
        banco.exec("ROLLBACK");
        throw problema;
      }
    },
  };
}

type Corpo = Record<string, never>;
type Item = Record<string, never> & {
  id: string; versao: number; status: string;
};

describe("cotações", () => {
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
    for (const papel of ["diretora", "comercial", "procurement", "processos", "estagiaria"]) {
      await pedir("/api/pessoas", {
        metodo: "POST",
        token: token("admin@exemplo.test"),
        corpo: { nome: `Pessoa ${papel}`, email: `${papel}@exemplo.test`, papel },
      });
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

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

  const como = (papel: string) => token(`${papel}@exemplo.test`);
  const admin = () => token("admin@exemplo.test");
  const itemDe = (corpo: Corpo) => (corpo as unknown as { item: Item }).item;

  async function criarOportunidade(extra: Record<string, unknown> = {}) {
    const resposta = await pedir("/api/oportunidades", {
      metodo: "POST",
      token: como("comercial"),
      corpo: {
        chaveEnvio: randomUUID(),
        conta: "Conta Exemplo",
        titulo: "Oportunidade exemplo",
        estagio: "qualificacao",
        valorBrl: 987654,
        probabilidade: 0.73,
        exclusivaFrictape: true,
        proximaAcao: "segredo-proxima-acao",
        ...extra,
      },
    });
    expect(resposta.status).toBe(201);
    return itemDe(resposta.corpo);
  }

  async function criarCotacao(
    origemId: string,
    extra: Record<string, unknown> = {},
    quem = "comercial",
  ) {
    const resposta = await pedir("/api/cotacoes", {
      metodo: "POST",
      token: como(quem),
      corpo: {
        chaveEnvio: randomUUID(),
        origemTipo: "oportunidade",
        origemId,
        quantidade: "10 unidades",
        dataResposta: "2027-02-01",
        ...extra,
      },
    });
    expect(resposta.status, JSON.stringify(resposta.corpo)).toBe(201);
    return itemDe(resposta.corpo);
  }

  async function mudar(
    id: string,
    versao: number,
    corpo: Record<string, unknown>,
    quem: string,
  ) {
    return pedir(`/api/cotacoes/${id}`, {
      metodo: "PATCH",
      token: quem === "admin" ? admin() : como(quem),
      corpo: { versao, ...corpo },
    });
  }

  it("processos e estagiária sem acesso; procurement não cria nem lê origem", async () => {
    const opp = await criarOportunidade();
    const cotacao = await criarCotacao(opp.id);
    for (const papel of ["processos", "estagiaria"]) {
      for (const [metodo, caminho, corpo] of [
        ["GET", "/api/cotacoes", undefined],
        ["GET", `/api/cotacoes/${cotacao.id}`, undefined],
        ["POST", "/api/cotacoes", { chaveEnvio: randomUUID(), origemTipo: "oportunidade", origemId: opp.id }],
        ["PATCH", `/api/cotacoes/${cotacao.id}`, { versao: 1, status: "solicitada" }],
        ["DELETE", `/api/cotacoes/${cotacao.id}`, { versao: 1 }],
      ] as [string, string, unknown?][]) {
        const resposta = await pedir(caminho, { metodo, token: como(papel), corpo });
        expect(resposta.status, `${papel} ${metodo} ${caminho}`).toBe(403);
        expect(JSON.stringify(resposta.corpo)).not.toContain("Oportunidade exemplo");
      }
      // Status da cotação ligada não aparece para quem não acessa Cotações.
      const pipeline = await pedir("/api/oportunidades", { token: como(papel) });
      expect(JSON.stringify(pipeline.corpo)).not.toContain("cotacaoStatus");
    }
    const criarProcurement = await pedir("/api/cotacoes", {
      metodo: "POST",
      token: como("procurement"),
      corpo: { chaveEnvio: randomUUID(), origemTipo: "oportunidade", origemId: opp.id },
    });
    expect(criarProcurement.status).toBe(403);
    expect((await pedir("/api/oportunidades", { token: como("procurement") })).status).toBe(403);
    expect((await pedir("/api/rfqs", { token: como("procurement") })).status).toBe(403);
  });

  it("origem Pipeline exclusiva copia só o necessário, sem valor nem probabilidade", async () => {
    const opp = await criarOportunidade();
    const cotacao = await criarCotacao(opp.id);
    expect(cotacao).toMatchObject({
      status: "nova",
      conta: "Conta Exemplo",
      titulo: "Oportunidade exemplo",
      quantidade: "10 unidades",
      origemTipo: "oportunidade",
      origemId: opp.id,
    });
    const listaProcurement = await pedir("/api/cotacoes", { token: como("procurement") });
    expect(listaProcurement.status).toBe(200);
    const texto = JSON.stringify(listaProcurement.corpo);
    for (const vazamento of [
      "987654", "0.73", "segredo-proxima-acao", "valorBrl", "probabilidade",
      "margem", "contato", "exclusiva",
    ]) {
      expect(texto, vazamento).not.toContain(vazamento);
    }
    // Pipeline mostra o status ligado para o lado Comercial.
    const pipeline = await pedir("/api/oportunidades", { token: como("comercial") });
    expect(JSON.stringify(pipeline.corpo)).toContain('"cotacaoStatus":"nova"');
  });

  it("origem RFQ copia referência, produtos e prazo, nunca o texto bruto", async () => {
    const rfqResposta = await pedir("/api/rfqs", {
      metodo: "POST",
      token: como("comercial"),
      corpo: {
        chaveEnvio: randomUUID(),
        conta: "Conta RFQ",
        titulo: "RFQ exemplo luminária",
        referencia: "REF-123",
        prazo: "04/01/2027",
        texto: "TEXTO-BRUTO-SECRETO luminária industrial",
        exclusiva: false,
      },
    });
    expect(rfqResposta.status).toBe(201);
    const rfq = itemDe(rfqResposta.corpo);
    const resposta = await pedir("/api/cotacoes", {
      metodo: "POST",
      token: como("comercial"),
      corpo: { chaveEnvio: randomUUID(), origemTipo: "rfq", origemId: rfq.id },
    });
    expect(resposta.status).toBe(201);
    const cotacao = itemDe(resposta.corpo);
    expect(cotacao).toMatchObject({
      conta: "Conta RFQ",
      referencia: "REF-123",
      prazoRfq: "04/01/2027",
    });
    expect(JSON.stringify(resposta.corpo)).not.toContain("TEXTO-BRUTO-SECRETO");
    const listaRfq = await pedir("/api/rfqs", { token: como("diretora") });
    expect(JSON.stringify(listaRfq.corpo)).toContain('"cotacaoStatus":"nova"');
  });

  it("fluxo completo com papéis, motivos, obrigatórios e histórico", async () => {
    const opp = await criarOportunidade();
    let cotacao = await criarCotacao(opp.id);

    // Procurement não solicita; comercial solicita.
    expect((await mudar(cotacao.id, 1, { status: "solicitada" }, "procurement")).status).toBe(403);
    let resposta = await mudar(cotacao.id, 1, { status: "solicitada" }, "comercial");
    expect(resposta.status).toBe(200);
    cotacao = itemDe(resposta.corpo);

    // Comercial não começa cotação; procurement devolve só com motivo.
    expect((await mudar(cotacao.id, cotacao.versao, { status: "em-cotacao" }, "comercial")).status).toBe(403);
    expect((await mudar(cotacao.id, cotacao.versao, { status: "devolvida" }, "procurement")).status).toBe(400);
    resposta = await mudar(
      cotacao.id, cotacao.versao,
      { status: "devolvida", motivo: "Falta especificação" }, "procurement",
    );
    expect(resposta.status).toBe(200);
    cotacao = itemDe(resposta.corpo);

    // Devolvida: comercial corrige e solicita de novo (diretora também pode).
    resposta = await mudar(
      cotacao.id, cotacao.versao,
      { especificacao: "Especificação completa", status: "solicitada" }, "diretora",
    );
    expect(resposta.status).toBe(200);
    cotacao = itemDe(resposta.corpo);

    resposta = await mudar(cotacao.id, cotacao.versao, { status: "em-cotacao" }, "procurement");
    expect(resposta.status).toBe(200);
    cotacao = itemDe(resposta.corpo);

    // Cotada exige custo, moeda, incoterm, lead time e validade.
    for (const faltando of [
      {},
      { custo: 100 },
      { custo: 100, moeda: "USD" },
      { custo: 100, moeda: "USD", incoterm: "FOB" },
      { custo: 100, moeda: "USD", incoterm: "FOB", leadTime: "45 dias" },
    ]) {
      const tentativa = await mudar(
        cotacao.id, cotacao.versao, { ...faltando, status: "cotada" }, "procurement",
      );
      expect(tentativa.status, JSON.stringify(faltando)).toBe(400);
    }
    resposta = await mudar(
      cotacao.id, cotacao.versao,
      {
        fabricante: "Fabricante Exemplo", custo: 1250.5, moeda: "usd",
        incoterm: "FOB", leadTime: "45 dias", validadeCotacao: "2027-03-01",
        status: "cotada",
      },
      "procurement",
    );
    expect(resposta.status).toBe(200);
    cotacao = itemDe(resposta.corpo);
    expect(cotacao).toMatchObject({ status: "cotada", moeda: "USD", custo: 1250.5 });

    // Cotada é fechada: não cancela, não volta e não edita campo nenhum.
    expect(
      (await mudar(cotacao.id, cotacao.versao, { status: "cancelada", motivo: "x" }, "comercial")).status,
    ).toBe(422);
    expect(
      (await mudar(cotacao.id, cotacao.versao, { status: "em-cotacao" }, "procurement")).status,
    ).toBe(422);
    expect(
      (await mudar(cotacao.id, cotacao.versao, { status: "solicitada" }, "comercial")).status,
    ).toBe(422);
    expect(
      (await mudar(cotacao.id, cotacao.versao, { titulo: "Outro título" }, "comercial")).status,
    ).toBe(422);
    expect(
      (await mudar(cotacao.id, cotacao.versao, { fabricante: "Outro" }, "procurement")).status,
    ).toBe(422);
    expect(
      (await mudar(cotacao.id, cotacao.versao, { custo: 999 }, "procurement")).status,
    ).toBe(422);

    const detalhe = await pedir(`/api/cotacoes/${cotacao.id}`, { token: como("procurement") });
    const historico = (detalhe.corpo as unknown as {
      historico: { acao: string; motivo: string; feitoPorNome: string; feitoEm: string }[];
    }).historico;
    expect(historico.map((h) => h.acao)).toEqual([
      "criada",
      "status:nova->solicitada",
      "status:solicitada->devolvida",
      "status:devolvida->solicitada",
      "status:solicitada->em-cotacao",
      "status:em-cotacao->cotada",
    ]);
    expect(historico[2].motivo).toBe("Falta especificação");
    expect(historico.every((h) => h.feitoPorNome && h.feitoEm)).toBe(true);
  });

  it("cancelar aberta exige motivo e lado comercial; admin faz ações de Compras", async () => {
    const opp = await criarOportunidade();
    let cotacao = await criarCotacao(opp.id);
    expect((await mudar(cotacao.id, 1, { status: "cancelada" }, "comercial")).status).toBe(400);
    expect(
      (await mudar(cotacao.id, 1, { status: "cancelada", motivo: "Cliente desistiu" }, "procurement")).status,
    ).toBe(403);
    let resposta = await mudar(
      cotacao.id, 1, { status: "cancelada", motivo: "Cliente desistiu" }, "comercial",
    );
    expect(resposta.status).toBe(200);
    expect(itemDe(resposta.corpo).status).toBe("cancelada");

    cotacao = await criarCotacao(opp.id);
    resposta = await mudar(cotacao.id, 1, { status: "solicitada" }, "admin");
    cotacao = itemDe(resposta.corpo);
    resposta = await mudar(cotacao.id, cotacao.versao, { status: "em-cotacao" }, "admin");
    expect(resposta.status).toBe(200);
    cotacao = itemDe(resposta.corpo);
    resposta = await mudar(
      cotacao.id, cotacao.versao,
      { custo: 10, moeda: "EUR", incoterm: "CIF", leadTime: "30 dias", validadeCotacao: "2027-04-01", status: "cotada" },
      "admin",
    );
    expect(resposta.status).toBe(200);
  });

  it("cada lado edita só os campos dele e só nos status certos", async () => {
    const opp = await criarOportunidade();
    let cotacao = await criarCotacao(opp.id);
    // Compras não edita campo comercial; comercial não edita campo de Compras.
    expect((await mudar(cotacao.id, 1, { titulo: "Outro" }, "procurement")).status).toBe(403);
    expect((await mudar(cotacao.id, 1, { fabricante: "X" }, "comercial")).status).toBe(403);
    // Campo desconhecido (margem) é recusado.
    expect((await mudar(cotacao.id, 1, { margem: 0.5 }, "comercial")).status).toBe(400);
    const criarComMargem = await pedir("/api/cotacoes", {
      metodo: "POST",
      token: como("comercial"),
      corpo: { chaveEnvio: randomUUID(), origemTipo: "oportunidade", origemId: opp.id, margem: 0.5 },
    });
    expect(criarComMargem.status).toBe(400);

    let resposta = await mudar(cotacao.id, 1, { status: "solicitada" }, "comercial");
    cotacao = itemDe(resposta.corpo);
    resposta = await mudar(cotacao.id, cotacao.versao, { status: "em-cotacao" }, "procurement");
    cotacao = itemDe(resposta.corpo);
    // Em cotação, comercial não muda mais os campos dele.
    expect(
      (await mudar(cotacao.id, cotacao.versao, { quantidade: "20" }, "comercial")).status,
    ).toBe(422);
    // Procurement edita os campos de Compras em cotação.
    resposta = await mudar(cotacao.id, cotacao.versao, { fabricante: "Fabricante Exemplo" }, "procurement");
    expect(resposta.status).toBe(200);
    cotacao = itemDe(resposta.corpo);
    // Diretora não edita campos de Compras.
    expect(
      (await mudar(cotacao.id, cotacao.versao, { fabricante: "Y" }, "diretora")).status,
    ).toBe(403);
  });

  it("valida link, moeda, custo e datas sem adivinhar", async () => {
    const opp = await criarOportunidade();
    for (const extra of [
      { linkAnexos: "javascript:alert(1)" },
      { linkAnexos: "nao-e-url" },
      { dataResposta: "2027-02-30" },
      { dataResposta: "01/02/2027" },
    ]) {
      const resposta = await pedir("/api/cotacoes", {
        metodo: "POST",
        token: como("comercial"),
        corpo: {
          chaveEnvio: randomUUID(), origemTipo: "oportunidade", origemId: opp.id, ...extra,
        },
      });
      expect(resposta.status, JSON.stringify(extra)).toBe(400);
    }
    let cotacao = await criarCotacao(opp.id, { linkAnexos: "https://exemplo.test/anexos" });
    let resposta = await mudar(cotacao.id, 1, { status: "solicitada" }, "comercial");
    cotacao = itemDe(resposta.corpo);
    for (const corpo of [
      { moeda: "DOLAR" }, { custo: -5 }, { custo: 0 }, { validadeCotacao: "2027-13-01" },
    ]) {
      const tentativa = await mudar(cotacao.id, cotacao.versao, corpo, "procurement");
      expect(tentativa.status, JSON.stringify(corpo)).toBe(400);
    }
    resposta = await mudar(cotacao.id, cotacao.versao, { moeda: "brl" }, "procurement");
    expect(itemDe(resposta.corpo)).toMatchObject({ moeda: "BRL" });
  });

  it("ordenada pela data limite, sem data por último; alertas de vencida e validade", async () => {
    const opp = await criarOportunidade();
    await criarCotacao(opp.id, { titulo: "Sem data", dataResposta: "" });
    await criarCotacao(opp.id, { titulo: "Depois", dataResposta: "2027-03-01" });
    await criarCotacao(opp.id, { titulo: "Antes", dataResposta: "2027-01-15" });
    const lista = await pedir("/api/cotacoes", { token: como("procurement") });
    const titulos = (lista.corpo as unknown as { itens: { titulo: string }[] })
      .itens.map((c) => c.titulo);
    expect(titulos).toEqual(["Antes", "Depois", "Sem data"]);

    expect(cotacaoVencida("solicitada", "2026-12-01", "2026-12-30")).toBe(true);
    expect(cotacaoVencida("cotada", "2026-12-01", "2026-12-30")).toBe(false);
    expect(cotacaoVencida("solicitada", "", "2026-12-30")).toBe(false);
    expect(cotacaoVencida("solicitada", "2026-12-30", "2026-12-30")).toBe(false);
    expect(validadeCotacaoVencida("cotada", "2026-12-01", "2026-12-30")).toBe(true);
    expect(validadeCotacaoVencida("em-cotacao", "2026-12-01", "2026-12-30")).toBe(false);
  });

  it("chave de envio, conflito de versão e apagar recuperável", async () => {
    const opp = await criarOportunidade();
    const chave = randomUUID();
    const corpo = {
      chaveEnvio: chave, origemTipo: "oportunidade", origemId: opp.id,
      quantidade: "10 unidades",
    };
    const primeira = await pedir("/api/cotacoes", {
      metodo: "POST", token: como("comercial"), corpo,
    });
    expect(primeira.status).toBe(201);
    const repetida = await pedir("/api/cotacoes", {
      metodo: "POST", token: como("comercial"), corpo,
    });
    expect(repetida.status).toBe(200);
    expect(itemDe(repetida.corpo).id).toBe(itemDe(primeira.corpo).id);
    const diferente = await pedir("/api/cotacoes", {
      metodo: "POST", token: como("comercial"),
      corpo: { ...corpo, quantidade: "99 unidades" },
    });
    expect(diferente.status).toBe(409);
    const outraPessoa = await pedir("/api/cotacoes", {
      metodo: "POST", token: como("diretora"), corpo,
    });
    expect(outraPessoa.status).toBe(409);
    expect(JSON.stringify(outraPessoa.corpo)).not.toContain("Oportunidade exemplo");

    const cotacao = itemDe(primeira.corpo);
    const conflito = await mudar(cotacao.id, 99, { quantidade: "20" }, "comercial");
    expect(conflito.status).toBe(409);
    expect(JSON.stringify(conflito.corpo)).toContain("conflito");

    // Procurement só apaga o próprio (não criou esta); comercial apaga a dele.
    expect(
      (await pedir(`/api/cotacoes/${cotacao.id}`, {
        metodo: "DELETE", token: como("procurement"), corpo: { versao: cotacao.versao },
      })).status,
    ).toBe(403);
    const apagada = await pedir(`/api/cotacoes/${cotacao.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: cotacao.versao },
    });
    expect(apagada.status).toBe(200);
    const lista = await pedir("/api/cotacoes", { token: como("comercial") });
    expect(JSON.stringify(lista.corpo)).not.toContain(cotacao.id);
    // Comercial não recupera; diretora recupera e o histórico guarda os dois atos.
    expect(
      (await pedir(`/api/cotacoes/${cotacao.id}/restaurar`, {
        metodo: "POST", token: como("comercial"), corpo: {},
      })).status,
    ).toBe(403);
    const restaurada = await pedir(`/api/cotacoes/${cotacao.id}/restaurar`, {
      metodo: "POST", token: como("diretora"), corpo: {},
    });
    expect(restaurada.status).toBe(200);
    const detalhe = await pedir(`/api/cotacoes/${cotacao.id}`, { token: como("comercial") });
    const acoes = (detalhe.corpo as unknown as { historico: { acao: string }[] })
      .historico.map((h) => h.acao);
    expect(acoes).toEqual(["criada", "apagada", "restaurada"]);
  });

  it("origem inexistente ou apagada não cria cotação", async () => {
    const inexistente = await pedir("/api/cotacoes", {
      metodo: "POST",
      token: como("comercial"),
      corpo: { chaveEnvio: randomUUID(), origemTipo: "rfq", origemId: randomUUID() },
    });
    expect(inexistente.status).toBe(404);
    const semOrigem = await pedir("/api/cotacoes", {
      metodo: "POST",
      token: como("comercial"),
      corpo: { chaveEnvio: randomUUID(), titulo: "Solta" },
    });
    expect(semOrigem.status).toBe(400);
  });

  // Falha forçada no histórico: a mudança inteira volta atrás, porque
  // cotação e histórico gravam no mesmo batch (transação do D1).
  function bancoTeste(): DatabaseSync {
    return (env.DB as { banco: DatabaseSync }).banco;
  }
  function falharHistorico() {
    bancoTeste().exec(
      `CREATE TRIGGER falhar_historico_teste
       BEFORE INSERT ON cotacoes_historico
       BEGIN SELECT RAISE(ABORT, 'falha forçada no histórico'); END`,
    );
  }
  function pararFalhaHistorico() {
    bancoTeste().exec("DROP TRIGGER falhar_historico_teste");
  }
  function contar(tabela: string): number {
    return (bancoTeste()
      .prepare(`SELECT COUNT(*) AS total FROM ${tabela}`)
      .get() as { total: number }).total;
  }
  async function acoesHistorico(id: string): Promise<string[]> {
    const detalhe = await pedir(`/api/cotacoes/${id}`, { token: admin() });
    return (detalhe.corpo as unknown as { historico: { acao: string }[] })
      .historico.map((h) => h.acao);
  }

  function pessoaId(email: string): string {
    return (bancoTeste()
      .prepare("SELECT id FROM pessoas WHERE email = ?")
      .get(email) as { id: string }).id;
  }
  // Congela o relógio para a mudança vencedora e a perdedora caírem no
  // mesmo milissegundo, como numa corrida de verdade.
  function congelarAgora(): string {
    const agora = new Date();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(agora);
    return agora.toISOString();
  }
  // Simula outra mudança gravando entre a leitura e o UPDATE desta
  // requisição: o efeito roda quando o UPDATE é preparado, antes de
  // executar. Devolve a função que desfaz a simulação.
  function simularVencedor(efeito: () => void): () => void {
    const db = env.DB as { prepare: (sql: string) => unknown };
    const original = db.prepare.bind(db);
    let disparou = false;
    db.prepare = (sql: string) => {
      if (!disparou && sql.includes("UPDATE cotacoes")) {
        disparou = true;
        efeito();
      }
      return original(sql);
    };
    return () => {
      db.prepare = original;
    };
  }

  it("criar é atômico: falha no histórico não grava a cotação nem consome a chave", async () => {
    const opp = await criarOportunidade();
    const corpo = {
      chaveEnvio: randomUUID(), origemTipo: "oportunidade", origemId: opp.id,
    };
    falharHistorico();
    const falhou = await pedir("/api/cotacoes", {
      metodo: "POST", token: como("comercial"), corpo,
    });
    expect(falhou.status).toBe(500);
    expect(contar("cotacoes")).toBe(0);
    expect(contar("cotacoes_historico")).toBe(0);
    pararFalhaHistorico();
    const repetida = await pedir("/api/cotacoes", {
      metodo: "POST", token: como("comercial"), corpo,
    });
    expect(repetida.status).toBe(201);
    expect(await acoesHistorico(itemDe(repetida.corpo).id)).toEqual(["criada"]);
    // Envio repetido com a mesma chave não gera segundo histórico.
    const deNovo = await pedir("/api/cotacoes", {
      metodo: "POST", token: como("comercial"), corpo,
    });
    expect(deNovo.status).toBe(200);
    expect(contar("cotacoes_historico")).toBe(1);
  });

  it("editar é atômico: falha no histórico mantém status, versão e histórico", async () => {
    const opp = await criarOportunidade();
    const cotacao = await criarCotacao(opp.id);
    falharHistorico();
    const falhou = await mudar(cotacao.id, 1, { status: "solicitada" }, "comercial");
    expect(falhou.status).toBe(500);
    pararFalhaHistorico();
    const detalhe = await pedir(`/api/cotacoes/${cotacao.id}`, { token: admin() });
    expect(itemDe(detalhe.corpo)).toMatchObject({ status: "nova", versao: 1 });
    expect(await acoesHistorico(cotacao.id)).toEqual(["criada"]);
    const ok = await mudar(cotacao.id, 1, { status: "solicitada" }, "comercial");
    expect(ok.status).toBe(200);
    expect(await acoesHistorico(cotacao.id)).toEqual([
      "criada", "status:nova->solicitada",
    ]);
    // Conflito de versão não grava histórico.
    const conflito = await mudar(
      cotacao.id, 1, { quantidade: "20 unidades" }, "comercial",
    );
    expect(conflito.status).toBe(409);
    expect(contar("cotacoes_historico")).toBe(2);
  });

  it("apagar é atômico: falha no histórico mantém a cotação visível", async () => {
    const opp = await criarOportunidade();
    const cotacao = await criarCotacao(opp.id);
    falharHistorico();
    const falhou = await pedir(`/api/cotacoes/${cotacao.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: 1 },
    });
    expect(falhou.status).toBe(500);
    pararFalhaHistorico();
    const detalhe = await pedir(`/api/cotacoes/${cotacao.id}`, { token: admin() });
    expect(itemDe(detalhe.corpo)).toMatchObject({ versao: 1, apagadoEm: null });
    expect(await acoesHistorico(cotacao.id)).toEqual(["criada"]);
    // Apagar com versão errada também não grava histórico.
    const conflito = await pedir(`/api/cotacoes/${cotacao.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: 99 },
    });
    expect(conflito.status).toBe(409);
    expect(contar("cotacoes_historico")).toBe(1);
    const ok = await pedir(`/api/cotacoes/${cotacao.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: 1 },
    });
    expect(ok.status).toBe(200);
    expect(await acoesHistorico(cotacao.id)).toEqual(["criada", "apagada"]);
  });

  it("recuperar apagada é atômico: falha no histórico mantém apagada", async () => {
    const opp = await criarOportunidade();
    const cotacao = await criarCotacao(opp.id);
    // Recuperar quem não está apagada não grava histórico.
    const naoApagada = await pedir(`/api/cotacoes/${cotacao.id}/restaurar`, {
      metodo: "POST", token: como("diretora"), corpo: {},
    });
    expect(naoApagada.status).toBe(409);
    expect(contar("cotacoes_historico")).toBe(1);
    expect((await pedir(`/api/cotacoes/${cotacao.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: 1 },
    })).status).toBe(200);
    falharHistorico();
    const falhou = await pedir(`/api/cotacoes/${cotacao.id}/restaurar`, {
      metodo: "POST", token: como("diretora"), corpo: {},
    });
    expect(falhou.status).toBe(500);
    pararFalhaHistorico();
    const linha = bancoTeste()
      .prepare("SELECT apagado_em, versao FROM cotacoes WHERE id = ?")
      .get(cotacao.id) as { apagado_em: string | null; versao: number };
    expect(linha.apagado_em).toBeTruthy();
    expect(linha.versao).toBe(2);
    expect(await acoesHistorico(cotacao.id)).toEqual(["criada", "apagada"]);
    const ok = await pedir(`/api/cotacoes/${cotacao.id}/restaurar`, {
      metodo: "POST", token: como("diretora"), corpo: {},
    });
    expect(ok.status).toBe(200);
    expect(await acoesHistorico(cotacao.id)).toEqual([
      "criada", "apagada", "restaurada",
    ]);
  });

  // Corrida do mesmo ator no mesmo milissegundo: a mudança que perde o
  // conflito recebe 409 e não pode gravar um segundo histórico casando
  // com a versão/data/autor/status que a vencedora acabou de gravar.
  it("conflito do mesmo ator no mesmo milissegundo não duplica histórico ao editar, apagar e restaurar", async () => {
    const opp = await criarOportunidade();
    const comercialId = pessoaId("comercial@exemplo.test");
    const diretoraId = pessoaId("diretora@exemplo.test");

    // Editar: vencedora já levou a nova para solicitada na versão 2.
    const editada = await criarCotacao(opp.id);
    let agora = congelarAgora();
    let desfazer = simularVencedor(() => {
      bancoTeste()
        .prepare(
          "UPDATE cotacoes SET status = 'solicitada', versao = 2, " +
            "atualizado_por = ?, atualizado_em = ? WHERE id = ?",
        )
        .run(comercialId, agora, editada.id);
    });
    let resposta;
    try {
      resposta = await mudar(editada.id, 1, { status: "solicitada" }, "comercial");
    } finally {
      desfazer();
      vi.useRealTimers();
    }
    expect(resposta.status).toBe(409);
    expect(await acoesHistorico(editada.id)).toEqual(["criada"]);

    // Apagar: vencedora já apagou na versão 2, mesmo ator e instante.
    const apagada = await criarCotacao(opp.id);
    agora = congelarAgora();
    desfazer = simularVencedor(() => {
      bancoTeste()
        .prepare(
          "UPDATE cotacoes SET apagado_por = ?, apagado_em = ?, versao = 2, " +
            "atualizado_por = ?, atualizado_em = ? WHERE id = ?",
        )
        .run(comercialId, agora, comercialId, agora, apagada.id);
    });
    try {
      resposta = await pedir(`/api/cotacoes/${apagada.id}`, {
        metodo: "DELETE", token: como("comercial"), corpo: { versao: 1 },
      });
    } finally {
      desfazer();
      vi.useRealTimers();
    }
    expect(resposta.status).toBe(409);
    expect(await acoesHistorico(apagada.id)).toEqual(["criada"]);

    // Restaurar: vencedora já recuperou na versão 3, mesma diretora.
    const restaurada = await criarCotacao(opp.id);
    expect((await pedir(`/api/cotacoes/${restaurada.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: 1 },
    })).status).toBe(200);
    agora = congelarAgora();
    desfazer = simularVencedor(() => {
      bancoTeste()
        .prepare(
          "UPDATE cotacoes SET apagado_por = NULL, apagado_em = NULL, " +
            "restaurado_por = ?, restaurado_em = ?, versao = 3, " +
            "atualizado_por = ?, atualizado_em = ? WHERE id = ?",
        )
        .run(diretoraId, agora, diretoraId, agora, restaurada.id);
    });
    try {
      resposta = await pedir(`/api/cotacoes/${restaurada.id}/restaurar`, {
        metodo: "POST", token: como("diretora"), corpo: {},
      });
    } finally {
      desfazer();
      vi.useRealTimers();
    }
    expect(resposta.status).toBe(409);
    expect(await acoesHistorico(restaurada.id)).toEqual(["criada", "apagada"]);
  });

  // Entre a leitura e o UPDATE, a cotação foi recuperada, editada e
  // apagada de novo: está apagada, mas em outra versão e outro status.
  // Restaurar por cima disso apagaria esse ciclo sem histórico.
  it("restaurar não pega cotação apagada de novo em outra versão: 409 sem histórico", async () => {
    const opp = await criarOportunidade();
    const cotacao = await criarCotacao(opp.id);
    expect((await pedir(`/api/cotacoes/${cotacao.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: 1 },
    })).status).toBe(200);
    const comercialId = pessoaId("comercial@exemplo.test");
    const agora = congelarAgora();
    const desfazer = simularVencedor(() => {
      bancoTeste()
        .prepare(
          "UPDATE cotacoes SET status = 'solicitada', versao = 5, " +
            "apagado_por = ?, apagado_em = ?, atualizado_por = ?, " +
            "atualizado_em = ? WHERE id = ?",
        )
        .run(comercialId, agora, comercialId, agora, cotacao.id);
    });
    let resposta;
    try {
      resposta = await pedir(`/api/cotacoes/${cotacao.id}/restaurar`, {
        metodo: "POST", token: como("diretora"), corpo: {},
      });
    } finally {
      desfazer();
      vi.useRealTimers();
    }
    expect(resposta.status).toBe(409);
    expect(JSON.stringify(resposta.corpo)).toContain("conflito");
    const linha = bancoTeste()
      .prepare("SELECT status, versao, apagado_em FROM cotacoes WHERE id = ?")
      .get(cotacao.id) as { status: string; versao: number; apagado_em: string | null };
    expect(linha).toMatchObject({ status: "solicitada", versao: 5 });
    expect(linha.apagado_em).toBeTruthy();
    expect(await acoesHistorico(cotacao.id)).toEqual(["criada", "apagada"]);
  });

});
