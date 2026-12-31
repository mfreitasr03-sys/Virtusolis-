import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste } from "./sessao-teste";

/** Dashboard: agregados do banco com corte de contatos/margem por papel. */
const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);
const PAPEIS = ["administrador", "diretora", "comercial", "procurement", "processos", "estagiaria"] as const;

function gerarChave() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
  return { kid: "chave-teste", privateKey, publica: { kid: "chave-teste", kty: "RSA", n: jwk.n, e: jwk.e } };
}

describe("leitura do Dashboard por papel", () => {
  let chave: ReturnType<typeof gerarChave>;
  let banco: DatabaseSync;
  let env: Record<string, unknown>;

  function token(email: string): string {
    const agora = Math.floor(Date.now() / 1000);
    const codificar = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString("base64url");
    const corpo = `${codificar({ alg: "RS256", kid: chave.kid, typ: "JWT" })}.${codificar({
      iss: `https://${EQUIPE}`, aud: AUD, exp: agora + 3600, iat: agora, email,
    })}`;
    return `${corpo}.${createSign("RSA-SHA256").update(corpo).sign(chave.privateKey).toString("base64url")}`;
  }

  async function pedir(caminho: string, email: string, corpo?: unknown) {
    const resposta = await worker.fetch(new Request(`https://sistema.exemplo.test${caminho}`, {
      method: corpo === undefined ? "GET" : "POST",
      headers: {
        cookie: cookieSessaoTeste(banco, email, "administrador@exemplo.test"),
        ...(corpo === undefined ? {} : { "content-type": "application/json", origin: "https://sistema.exemplo.test" }),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    }), env as never);
    return { status: resposta.status, corpo: await resposta.json() as Record<string, never> };
  }

  beforeEach(async () => {
    chave = gerarChave();
    banco = new DatabaseSync(":memory:");
    for (const arquivo of [
      "0001_pessoas.sql", "0002_rfqs_pipeline.sql", "0003_workspace.sql",
      "0004_backup.sql", "0005_radar.sql", "0006_vinculos_autor.sql",
      "0007_ia_uso.sql", "0008_ia_neurons.sql", "0009_gestao_90_dias.sql", "0011_cotacoes.sql", "0012_cotacoes_mutacao.sql", "0013_auth_propria.sql", "0014_auth_tabelas.sql", "0015_tentativas_auth.sql", "0016_totp.sql", "0017_totp_correcoes.sql",
    ]) banco.exec(readFileSync(`migrations/${arquivo}`, "utf8"));
    const db = {
      prepare(sql: string) {
        const comando = banco.prepare(sql);
        let valores: unknown[] = [];
        const stmt = {
          bind(...novos: unknown[]) { valores = novos; return stmt; },
          async first<T>() { return (comando.get(...(valores as never[])) as T) ?? null; },
          async all<T>() { return { results: comando.all(...(valores as never[])) as T[] }; },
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
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify({ keys: [chave.publica] }), { status: 200 },
    )));
    env = {
      DB: db, ACCESS_TEAM_DOMAIN: EQUIPE, ACCESS_AUD: AUD,
      PRIMEIRO_ADMIN_EMAIL: "administrador@exemplo.test",
      TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres",
      ACCESS_CERTS_URL: `http://127.0.0.1:3101/certs?caso=${randomUUID()}`,
      AI: { run: async () => { throw new Error("IA real não pode ser chamada"); } },
    };
    await pedir("/api/eu", "administrador@exemplo.test");
    for (const papel of PAPEIS.slice(1)) {
      const resposta = await pedir("/api/pessoas", "administrador@exemplo.test", {
        nome: `Pessoa ${papel}`, email: `${papel}@exemplo.test`, papel,
      });
      expect(resposta.status).toBe(201);
    }
    const agora = "2026-12-19T12:00:00.000Z";
    const contas = [
      ["conta-a", "Conta Demo A", "A", "Wolf Safety"],
      ["conta-b", "Conta Demo B", "B", "Frictape"],
      ["conta-c", "Conta Demo C", "C", "Roxtec"],
    ] as const;
    for (const [id, nome, prioridade, produto] of contas) {
      banco.prepare("INSERT INTO radar_contas (id,nome,prioridade,ativo,dados,versao,atualizado_em) VALUES (?,?,?,1,?,1,?)")
        .run(id, nome, prioridade, JSON.stringify({
          id, name: nome, priority: prioridade, segment: "Offshore", potential: "Demo",
          helideck: null, coreFit: "nucleo",
          portal: { name: "Portal Demo", identified: true, confidence: "Alta", note: null },
        }), agora);
      banco.prepare("INSERT INTO radar_ofertas (conta_id,ativo,dados,versao,atualizado_em) VALUES (?,1,?,1,?)")
        .run(id, JSON.stringify({
          accountId: id, strongestFit: produto, openingOffer: "Demo", crossSell: "Demo",
          buyerContact: "Contato Demo", specifierContact: "Especificador Demo", nextListAction: "Demo",
        }), agora);
    }
    banco.prepare("INSERT INTO radar_contatos (id,conta_id,ativo,dados,versao,atualizado_em) VALUES ('contato-1','conta-a',1,?,1,?)")
      .run(JSON.stringify({
        id: "contato-1", accountId: "conta-a", empresaNome: "Conta Demo A",
        name: "Contato Demo", role: "Gerente", buyingRole: "Comprador direto (processo de compra)",
      }), agora);
    const admin = banco.prepare("SELECT id FROM pessoas WHERE papel='administrador'").get() as { id: string };
    const rfqs = [
      ["rfq-1", "Conta Demo A", "Demo luminárias", "DEMO-01", "2027-01-20", '["Wolf Safety"]'],
      ["rfq-2", "Conta Demo B", "Demo Frictape", "DEMO-02", "2027-02-05", '["Frictape"]'],
      ["rfq-3", "Conta Demo C", "Demo Roxtec", "DEMO-03", "2027-02-12", '["Roxtec"]'],
    ] as const;
    for (const [id, conta, titulo, referencia, prazo, produtos] of rfqs) {
      banco.prepare(`INSERT INTO rfqs (id,chave_envio,conta,titulo,referencia,prazo,texto,exclusiva,produtos,versao,criado_por,criado_em,atualizado_por,atualizado_em)
        VALUES (?,?,?,?,?,?,'texto demo',0,?,1,?,?,?,?)`)
        .run(id, `chave-${id}`, conta, titulo, referencia, prazo, produtos, admin.id, agora, admin.id, agora);
    }
    const opps = [
      ["opp-1", "Conta Demo A", "Demo Wolf", "qualificacao", 180000, 0.3],
      ["opp-2", "Conta Demo B", "Demo Frictape", "proposta", 450000, 0.55],
      ["opp-3", "Conta Demo C", "Demo Roxtec", "negociacao", 900000, 0.8],
      ["opp-4", "Conta Demo A", "Demo ganha", "ganha", 999000, 1],
    ] as const;
    for (const [id, conta, titulo, estagio, valor, probabilidade] of opps) {
      banco.prepare(`INSERT INTO oportunidades (id,chave_envio,conta,titulo,estagio,valor_brl,probabilidade,exclusiva_frictape,proxima_acao,follow_up,versao,criado_por,criado_em,atualizado_por,atualizado_em)
        VALUES (?,?,?,?,?,?,?,0,'','',1,?,?,?,?)`)
        .run(id, `chave-${id}`, conta, titulo, estagio, valor, probabilidade, admin.id, agora, admin.id, agora);
    }
    const dia = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
    banco.prepare("INSERT INTO ia_uso_dia (dia,pessoa_id,leituras,neurons) VALUES (?,?,3,10)")
      .run(dia, admin.id);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("agrega contas, RFQs, Pipeline, produtos, prazos e IA do banco", async () => {
    const resposta = await pedir("/api/dashboard", "administrador@exemplo.test");
    expect(resposta.status).toBe(200);
    const dashboard = resposta.corpo.dashboard as Record<string, never>;
    expect(dashboard).toMatchObject({
      contasAtivas: 3,
      rfqsAbertas: 3,
      contatos: { total: 1, compradoresDiretos: 1 },
      pipeline: { brutoBrl: 1530000, ponderadoBrl: 1021500, oportunidadesAbertas: 3 },
      ia: { configurada: true, restantesHoje: 2, leiturasPorDia: 5 },
    });
    expect(dashboard.prioridades).toEqual([
      { prioridade: "A", total: 1 }, { prioridade: "B", total: 1 }, { prioridade: "C", total: 1 },
    ]);
    expect(dashboard.proximosPrazos).toMatchObject([
      { referencia: "DEMO-01", prazo: "2027-01-20" },
      { referencia: "DEMO-02", prazo: "2027-02-05" },
      { referencia: "DEMO-03", prazo: "2027-02-12" },
    ]);
    const pipeline = dashboard.pipeline as Record<string, never>;
    expect(pipeline.porEstagio).toMatchObject([
      { estagio: "qualificacao", totalBrl: 180000, quantidade: 1 },
      { estagio: "proposta", totalBrl: 450000, quantidade: 1 },
      { estagio: "negociacao", totalBrl: 900000, quantidade: 1 },
      { estagio: "fechamento", totalBrl: 0, quantidade: 0 },
    ]);
    expect(pipeline.porProduto).toMatchObject([
      { produto: "Wolf Safety", totalBrl: 180000 },
      { produto: "Frictape", totalBrl: 450000 },
      { produto: "Roxtec", totalBrl: 900000 },
    ]);
    expect(resposta.corpo.podeImportar).toBe(true);
    expect(resposta.corpo.podeBackup).toBe(true);
  });

  it("exclusiva manda no produto, conta casa sem caixa e prazo vencido ou inválido fica fora", async () => {
    const admin = banco.prepare("SELECT id FROM pessoas WHERE papel='administrador'").get() as { id: string };
    const agora = "2026-12-19T12:00:00.000Z";
    banco.prepare(`INSERT INTO oportunidades (id,chave_envio,conta,titulo,estagio,valor_brl,probabilidade,exclusiva_frictape,proxima_acao,follow_up,versao,criado_por,criado_em,atualizado_por,atualizado_em)
      VALUES ('opp-exclusiva','chave-opp-exclusiva','conta demo a','Demo exclusiva','fechamento',10000,0.9,1,'','',1,?,?,?,?)`)
      .run(admin.id, agora, admin.id, agora);
    banco.prepare(`INSERT INTO oportunidades (id,chave_envio,conta,titulo,estagio,valor_brl,probabilidade,exclusiva_frictape,proxima_acao,follow_up,versao,criado_por,criado_em,atualizado_por,atualizado_em)
      VALUES ('opp-sem-valor','chave-opp-sem-valor','Conta Fora da Base','Demo sem valor','qualificacao',NULL,NULL,0,'','',1,?,?,?,?)`)
      .run(admin.id, agora, admin.id, agora);
    for (const [id, prazo] of [["rfq-vencida", "2020-01-01"], ["rfq-invalida", "31/02/2027"], ["rfq-texto", "início de janeiro"]] as const) {
      banco.prepare(`INSERT INTO rfqs (id,chave_envio,conta,titulo,referencia,prazo,texto,exclusiva,produtos,versao,criado_por,criado_em,atualizado_por,atualizado_em)
        VALUES (?,?,'Conta Demo A','Demo prazo',?,?,'texto demo',0,'[]',1,?,?,?,?)`)
        .run(id, `chave-${id}`, id, prazo, admin.id, agora, admin.id, agora);
    }
    const resposta = await pedir("/api/dashboard", "administrador@exemplo.test");
    const dashboard = resposta.corpo.dashboard as Record<string, never>;
    const pipeline = dashboard.pipeline as Record<string, never>;
    expect(pipeline.porProduto).toMatchObject([
      { produto: "Wolf Safety", totalBrl: 180000 },
      { produto: "Frictape", totalBrl: 460000, quantidade: 2 },
      { produto: "Roxtec", totalBrl: 900000 },
      { produto: "A validar", quantidade: 1, quantidadeComValor: 0, totalBrl: 0 },
    ]);
    expect((dashboard.proximosPrazos as { referencia: string }[]).map((item) => item.referencia))
      .toEqual(["DEMO-01", "DEMO-02", "DEMO-03"]);
    expect(dashboard.rfqsAbertas).toBe(6);
  });

  it("corta contatos e margem no servidor conforme o papel", async () => {
    for (const papel of PAPEIS) {
      const resposta = await pedir("/api/dashboard", `${papel}@exemplo.test`);
      if (papel === "procurement") {
        expect(resposta.status).toBe(403);
        expect(JSON.stringify(resposta.corpo)).not.toContain("contato demo");
        continue;
      }
      expect(resposta.status).toBe(200);
      const serializado = JSON.stringify(resposta.corpo).toLowerCase();
      const dashboard = resposta.corpo.dashboard as Record<string, never>;
      const kpis = resposta.corpo.kpis as Record<string, never>;
      if (["administrador", "diretora", "comercial"].includes(papel)) {
        expect(dashboard.contatos).toMatchObject({ total: 1 });
        expect(kpis.contacts).toBe(1);
      } else {
        expect(dashboard).not.toHaveProperty("contatos");
        expect(kpis).not.toHaveProperty("contacts");
        expect(kpis).not.toHaveProperty("directBuyers");
        expect(kpis).not.toHaveProperty("orphanContacts");
        expect(serializado).not.toContain("contato demo");
      }
      if (["processos", "estagiaria"].includes(papel)) {
        expect(serializado).not.toContain("margem");
        expect(dashboard).not.toHaveProperty("margem");
      }
      expect(resposta.corpo.podeImportar).toBe(papel === "administrador");
      expect(resposta.corpo.podeBackup).toBe(papel === "administrador");
    }
  });

  it("sem base, mantém RFQ, Pipeline e IA e sinaliza base vazia", async () => {
    banco.exec("DELETE FROM radar_ofertas; DELETE FROM radar_contatos; DELETE FROM radar_contas;");
    const resposta = await pedir("/api/dashboard", "processos@exemplo.test");
    expect(resposta.status).toBe(200);
    expect(resposta.corpo.carregada).toBe(false);
    expect(resposta.corpo.kpis).toBeNull();
    expect(resposta.corpo.dashboard).toMatchObject({
      contasAtivas: 0, rfqsAbertas: 3,
      pipeline: { brutoBrl: 1530000, ponderadoBrl: 1021500 },
    });
  });
});
