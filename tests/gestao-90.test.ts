import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste } from "./sessao-teste";
import { gestao90Padrao, score90, validarGestao90 } from "../src/domain/gestao90";
import { cancelarRestauracao, confirmarRestauracao, exportarBackupCompartilhado, lerArquivoBackup, prepararRestauracao } from "../src/components/backupCompartilhado";

const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);
const PAPEIS = ["administrador", "diretora", "comercial", "procurement", "processos", "estagiaria"] as const;

describe("Gestão 90 dias", () => {
  let chave: ReturnType<typeof gerarChave>;
  let banco: DatabaseSync;
  let env: Record<string, unknown>;
  function gerarChave() {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
    return { kid: "chave-teste", privateKey, publica: { kid: "chave-teste", kty: "RSA", n: jwk.n, e: jwk.e } };
  }
  function token(email: string) {
    const agora = Math.floor(Date.now() / 1000);
    const cod = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const corpo = `${cod({ alg: "RS256", kid: chave.kid })}.${cod({ iss: `https://${EQUIPE}`, aud: AUD, exp: agora + 3600, email })}`;
    return `${corpo}.${createSign("RSA-SHA256").update(corpo).sign(chave.privateKey).toString("base64url")}`;
  }
  async function pedir(caminho: string, papel: string, metodo = "GET", corpo?: unknown) {
    const resposta = await worker.fetch(new Request(`https://sistema.exemplo.test${caminho}`, {
      method: metodo,
      headers: { cookie: cookieSessaoTeste(banco, `${papel}@exemplo.test`, "administrador@exemplo.test"),
        ...(corpo === undefined ? {} : { "content-type": "application/json", origin: "https://sistema.exemplo.test" }) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    }), env as never);
    return { status: resposta.status, corpo: await resposta.json() as Record<string, never> };
  }
  beforeEach(async () => {
    chave = gerarChave(); banco = new DatabaseSync(":memory:");
    for (const arquivo of ["0001_pessoas.sql", "0002_rfqs_pipeline.sql", "0003_workspace.sql", "0004_backup.sql", "0005_radar.sql", "0006_vinculos_autor.sql", "0007_ia_uso.sql", "0008_ia_neurons.sql", "0009_gestao_90_dias.sql", "0011_cotacoes.sql", "0012_cotacoes_mutacao.sql", "0013_auth_propria.sql", "0014_auth_tabelas.sql", "0015_tentativas_auth.sql", "0016_totp.sql", "0017_totp_correcoes.sql"])
      banco.exec(readFileSync(`migrations/${arquivo}`, "utf8"));
    banco.exec(readFileSync("migrations/0018_feed_offshore.sql", "utf8"));
    banco.exec(readFileSync("migrations/0019_limpeza_apagados_teste.sql", "utf8"));
    banco.exec(readFileSync("migrations/0020_inteligencia_offshore.sql", "utf8"));
    const db = {
      prepare(sql: string) {
        const comando = banco.prepare(sql); let valores: unknown[] = [];
        const stmt = { bind(...novos: unknown[]) { valores = novos; return stmt; },
          async first<T>() { return (comando.get(...(valores as never[])) as T) ?? null; },
          async all<T>() { return { results: comando.all(...(valores as never[])) as T[] }; },
          async run() { const r = comando.run(...(valores as never[])); return { meta: { changes: Number(r.changes) } }; } };
        return stmt;
      },
      async batch(statements: { run(): Promise<unknown> }[]) {
        const resultados = []; for (const stmt of statements) resultados.push(await stmt.run()); return resultados;
      },
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ keys: [chave.publica] }), { status: 200 })));
    env = { DB: db, ACCESS_TEAM_DOMAIN: EQUIPE, ACCESS_AUD: AUD,
      PRIMEIRO_ADMIN_EMAIL: "administrador@exemplo.test",
      TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres",
      ACCESS_CERTS_URL: `http://127.0.0.1:3101/certs?caso=${randomUUID()}` };
    await pedir("/api/eu", "administrador");
    for (const papel of PAPEIS.slice(1))
      expect((await pedir("/api/pessoas", "administrador", "POST", { nome: papel, email: `${papel}@exemplo.test`, papel })).status).toBe(201);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("score ponderado exige todos os critérios e respeita a meta de 80", () => {
    const gestao = gestao90Padrao();
    expect(score90(gestao)).toMatchObject({ score: null, pesoAvaliado: 0, meta: 80 });
    for (const criterio of Object.values(gestao.criterios)) criterio.nota = 80;
    expect(score90(gestao)).toMatchObject({ score: 80, pesoAvaliado: 100, atingiuMeta: true });
    gestao.criterios.estruturacao.nota = 100;
    expect(score90(gestao).score).toBe(84);
    expect(validarGestao90({ ...gestao, extra: true })).toBe(false);
    gestao.handoffs.push({ id: "h1", demanda: "Cotação", responsavelComercial: "A", responsavelCompras: "B",
      etapa: "devolvida", slaHoras: 24, prazo: "", devolucaoMotivo: "" });
    expect(validarGestao90(gestao)).toBe(false);
  });

  it("só administrador e diretora acessam; demais papéis recebem 403 sem dados", async () => {
    for (const papel of PAPEIS) {
      const eu = await pedir("/api/eu", papel);
      const permissoes = (eu.corpo.pessoa as Record<string, never>).permissoes as Record<string, never>;
      expect(permissoes.gestao90).toBe(papel === "administrador" || papel === "diretora");
      const resposta = await pedir("/api/gestao-90", papel);
      if (papel === "administrador" || papel === "diretora") {
        expect(resposta.status).toBe(200);
        expect(resposta.corpo.gestao).toBeTruthy();
      } else {
        expect(resposta.status).toBe(403);
        expect(JSON.stringify(resposta.corpo)).not.toContain("criterios");
        expect(JSON.stringify(resposta.corpo)).not.toContain("entregas");
      }
    }
  });

  it("diretora grava scorecard e plano, mas não vê nem grava a tarefa pessoal", async () => {
    const inicial = await pedir("/api/gestao-90", "diretora");
    expect(inicial.corpo).not.toHaveProperty("tarefaPessoal");
    const gestao = inicial.corpo.gestao as ReturnType<typeof gestao90Padrao>;
    gestao.criterios.frictape = { nota: 90, evidencia: "certificado apresentado" };
    gestao.entregas[0].responsavel = "Coordenador";
    const gravado = await pedir("/api/gestao-90", "diretora", "PUT", { gestao, versao: inicial.corpo.versao });
    expect(gravado.status).toBe(200);
    expect(gravado.corpo.versao).toBe(1);
    expect((await pedir("/api/gestao-90", "diretora", "PUT", { gestao, versao: 0 })).status).toBe(409);
    expect((await pedir("/api/gestao-90/tarefa-pessoal", "diretora", "PUT", {
      tarefa: { titulo: "Frictape", percentual: 10, prazo: "", certificado: "x", anotacao: "" }, versao: 0,
    })).status).toBe(403);
    const admin = await pedir("/api/gestao-90", "administrador");
    expect(admin.corpo.tarefaPessoal).toMatchObject({ percentual: null });
    const tarefa = await pedir("/api/gestao-90/tarefa-pessoal", "administrador", "PUT", {
      tarefa: { titulo: "Treinamento on-line Frictape (100%)", percentual: 40, prazo: "2027-02-09", certificado: "", anotacao: "individual" },
      versao: admin.corpo.tarefaVersao,
    });
    expect(tarefa.status).toBe(200);
    const diretoraDepois = await pedir("/api/gestao-90", "diretora");
    expect(JSON.stringify(diretoraDepois.corpo)).not.toContain("individual");
  });

  it("backup v6 inclui Gestão 90 dias e exclui a tarefa pessoal; v2 continua legível", async () => {
    const inicial = await pedir("/api/gestao-90", "administrador");
    await pedir("/api/gestao-90", "administrador", "PUT", { gestao: inicial.corpo.gestao, versao: 0 });
    await pedir("/api/gestao-90/tarefa-pessoal", "administrador", "PUT", {
      tarefa: { titulo: "Frictape", percentual: 40, prazo: "", certificado: "segredo-pessoal", anotacao: "" }, versao: 0,
    });
    const pedirBackup = async (caminho: string) => {
      const r = await pedir(caminho, "administrador");
      return { status: r.status, corpo: r.corpo };
    };
    const resultado = await exportarBackupCompartilhado(pedirBackup as never);
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.arquivo.versao).toBe(6);
    expect(resultado.arquivo.dados.gestao90).toHaveLength(1);
    expect(JSON.stringify(resultado.arquivo)).not.toContain("segredo-pessoal");
    const v2 = lerArquivoBackup(JSON.stringify({ sistema: "virtusolis-ai-hub", versao: 2, exportadoEm: "", dados: {} }));
    expect(v2).toMatchObject({ versao: 2 });
  });

  it("segunda gravação válida atualiza documento e tarefa pessoal", async () => {
    const inicial = await pedir("/api/gestao-90", "administrador");
    const gestao = inicial.corpo.gestao as ReturnType<typeof gestao90Padrao>;
    expect((await pedir("/api/gestao-90", "administrador", "PUT", { gestao, versao: 0 })).status).toBe(200);
    gestao.baseline.fonteUnica = "CRM";
    const segunda = await pedir("/api/gestao-90", "diretora", "PUT", { gestao, versao: 1 });
    expect(segunda.status).toBe(200);
    expect(segunda.corpo.versao).toBe(2);
    const tarefa = { titulo: "Frictape", percentual: 10, prazo: "", certificado: "", anotacao: "" };
    expect((await pedir("/api/gestao-90/tarefa-pessoal", "administrador", "PUT", { tarefa, versao: 0 })).status).toBe(200);
    tarefa.percentual = 20;
    const segundaTarefa = await pedir("/api/gestao-90/tarefa-pessoal", "administrador", "PUT", { tarefa, versao: 1 });
    expect(segundaTarefa.status).toBe(200);
    expect(segundaTarefa.corpo.tarefaVersao).toBe(2);
  });

  it("cancelar restauração v3 não grava; confirmar acrescenta; v2 com gestao90 é recusado", async () => {
    const pedirBackup = async (caminho: string, metodo = "GET", corpo?: Record<string, unknown>) => {
      const r = await pedir(caminho, "administrador", metodo, corpo);
      return { status: r.status, corpo: r.corpo };
    };
    const adminId = (banco.prepare("SELECT id FROM pessoas WHERE papel='administrador'").get() as { id: string }).id;
    const arquivo = {
      sistema: "virtusolis-ai-hub", versao: 3, exportadoEm: "2026-12-30T12:00:00.000Z",
      dados: { rfqs: [], oportunidades: [], workspace: [],
        autores: [{ id: adminId, nome: "administrador" }], vinculos: [],
        gestao90: [{ id: "gestao-90", dados: gestao90Padrao(), versao: 1,
          atualizadoPor: adminId, atualizadoEm: "2026-12-30T12:00:00.000Z" }] },
    };
    const preparada = await prepararRestauracao(arquivo as never, () => {}, pedirBackup as never);
    expect(preparada).toHaveProperty("restauracaoId");
    if (!("restauracaoId" in preparada)) return;
    expect(preparada.conferencia.totais.gestao90.novos).toBe(1);
    expect((await cancelarRestauracao(preparada.restauracaoId, pedirBackup as never)).ok).toBe(true);
    expect(banco.prepare("SELECT COUNT(*) AS total FROM gestao_90").get()).toMatchObject({ total: 0 });

    const preparada2 = await prepararRestauracao(arquivo as never, () => {}, pedirBackup as never);
    if (!("restauracaoId" in preparada2)) throw new Error("preparar v3");
    expect((await confirmarRestauracao(preparada2.restauracaoId, false, pedirBackup as never)).ok).toBe(true);
    expect(banco.prepare("SELECT COUNT(*) AS total FROM gestao_90").get()).toMatchObject({ total: 1 });

    const v2Adulterado = { ...arquivo, versao: 2 };
    const recusada = await prepararRestauracao(v2Adulterado as never, () => {}, pedirBackup as never);
    expect(recusada).toHaveProperty("aviso");
  });
});
