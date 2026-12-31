import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste } from "./sessao-teste";
import { buscarPetronect, chaveDedupe, criteriosPadrao, motivoFiltro, validarCriterios } from "../src/domain/cacador";
import { MotorCacador } from "../agente/motor";

const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);
const PAPEIS = ["administrador", "diretora", "comercial", "procurement", "processos", "estagiaria"] as const;

describe("Caçador agente", () => {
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
    for (const arquivo of ["0001_pessoas.sql", "0002_rfqs_pipeline.sql", "0003_workspace.sql", "0004_backup.sql", "0005_radar.sql", "0006_vinculos_autor.sql", "0007_ia_uso.sql", "0008_ia_neurons.sql", "0009_gestao_90_dias.sql", "0010_cacador_agente.sql", "0011_cotacoes.sql", "0012_cotacoes_mutacao.sql", "0013_auth_propria.sql", "0014_auth_tabelas.sql", "0015_tentativas_auth.sql", "0016_totp.sql", "0017_totp_correcoes.sql"])
      banco.exec(readFileSync(`migrations/${arquivo}`, "utf8"));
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

  it("critérios recusam portal real desligado e limite inválido", () => {
    expect(validarCriterios(criteriosPadrao())).toMatchObject({ portal: "simulado" });
    expect(validarCriterios({ ...criteriosPadrao(), portal: "petronect" })).toMatch(/desligado/);
    expect(validarCriterios({ ...criteriosPadrao(), limite: 0 })).toMatch(/Limite/);
    expect(() => buscarPetronect()).toThrow(/desligado/);
  });

  it("dedupe por portal e número; exclusiva e onshore são filtrados", () => {
    const c = { numero: "SIM-001", comprador: "A", titulo: "T", prazo: "x" };
    expect(chaveDedupe("simulado", c)).toBe(chaveDedupe("simulado", { ...c, titulo: "outro" }));
    const base = { ...c, descricao: "", link: "", termo: "", evidencia: "e",
      exclusivaFrictape: false, onshore: false, diasPublicacao: 1 };
    expect(motivoFiltro(base)).toBeNull();
    expect(motivoFiltro({ ...base, exclusivaFrictape: true })).toMatch(/Frictape exclusiva/);
    expect(motivoFiltro({ ...base, onshore: true })).toMatch(/Onshore/);
  });

  it("motor só busca depois do login confirmado e cancela aguardando", async () => {
    const motor = new MotorCacador();
    const tarefa = await motor.comandar("t1", criteriosPadrao());
    expect(tarefa.estado).toBe("aguardando_login");
    expect(tarefa.candidatos).toHaveLength(0);
    const buscada = await motor.confirmarLogin("t1");
    expect(buscada.estado).toBe("aguardando_revisao");
    expect(buscada.candidatos.length).toBeGreaterThan(0);
    await motor.comandar("t2", criteriosPadrao());
    expect((await motor.cancelar("t2")).estado).toBe("cancelada");
  });

  it("papéis: quem comanda recebe o nível certo e procurement não acessa", async () => {
    for (const papel of PAPEIS) {
      const r = await pedir("/api/cacador", papel);
      if (papel === "procurement" || papel === "processos" || papel === "estagiaria") {
        expect(r.status).toBe(403);
        expect(JSON.stringify(r.corpo)).not.toMatch(/candidatos/);
      } else {
        expect(r.status).toBe(200);
        expect(r.corpo.nivel).toBe("comandar");
      }
    }
    const negado = await pedir("/api/cacador", "procurement", "POST",
      { criterios: criteriosPadrao() });
    expect(negado.status).toBe(403);
  });

  it("fluxo simulado deduplica, filtra exclusiva, aprova uma RFQ e rejeita com motivo", async () => {
    const comando = await pedir("/api/cacador", "comercial", "POST",
      { criterios: criteriosPadrao() });
    expect(comando.status).toBe(200);
    const tarefa = (comando.corpo.tarefas as Record<string, never>[])[0];
    expect(tarefa.estado).toBe("aguardando_login");

    const busca = await pedir(`/api/cacador/tarefas/${tarefa.id}/confirmar-login`,
      "comercial", "POST", {});
    expect(busca.status).toBe(200);
    const candidatos = busca.corpo.candidatos as Record<string, never>[];
    expect(candidatos.map((c) => c.numero).sort()).toEqual(["SIM-001", "SIM-002", "SIM-004", "SIM-005"]);
    expect(JSON.stringify(busca.corpo)).not.toMatch(/SIM-003/);
    const tarefaBuscada = (busca.corpo.tarefas as Record<string, never>[])[0];
    expect(tarefaBuscada.estado).toBe("aguardando_revisao");
    expect(tarefaBuscada.resumo).toMatch(/1 duplicado/);
    expect(tarefaBuscada.resumo).toMatch(/1 filtrado/);

    const sim1 = candidatos.find((c) => c.numero === "SIM-001")!;
    const aprovado = await pedir(`/api/cacador/candidatos/${sim1.id}/aprovar`,
      "comercial", "POST", {});
    expect(aprovado.status).toBe(200);
    const rfqs = await pedir("/api/rfqs", "comercial");
    const itens = rfqs.corpo.itens as Record<string, never>[];
    expect(itens.filter((i) => i.processRef === "SIM-001")).toHaveLength(1);
    const repetido = await pedir(`/api/cacador/candidatos/${sim1.id}/aprovar`,
      "comercial", "POST", {});
    expect(repetido.status).toBe(409);

    const sim2 = candidatos.find((c) => c.numero === "SIM-002")!;
    expect((await pedir(`/api/cacador/candidatos/${sim2.id}/rejeitar`,
      "comercial", "POST", { motivo: "" })).status).toBe(400);
    const rejeitado = await pedir(`/api/cacador/candidatos/${sim2.id}/rejeitar`,
      "comercial", "POST", { motivo: "Fora do foco atual" });
    expect(rejeitado.status).toBe(200);
    expect(JSON.stringify(rejeitado.corpo.auditoria)).toMatch(/aprovacao/);
    expect(JSON.stringify(rejeitado.corpo.auditoria)).toMatch(/rejeicao/);
  });

  it("só o dono confirma login e pedido de outro site é recusado", async () => {
    const comando = await pedir("/api/cacador", "comercial", "POST",
      { criterios: criteriosPadrao() });
    const tarefa = (comando.corpo.tarefas as Record<string, never>[])[0];
    const alheio = await pedir(`/api/cacador/tarefas/${tarefa.id}/confirmar-login`,
      "diretora", "POST", {});
    expect(alheio.status).toBe(403);
    const cruzado = await worker.fetch(new Request(
      `https://sistema.exemplo.test/api/cacador/tarefas/${tarefa.id}/confirmar-login`, {
        method: "POST",
        headers: { cookie: cookieSessaoTeste(banco, "comercial@exemplo.test", "administrador@exemplo.test"),
          "content-type": "application/json", origin: "https://outro.exemplo.test" },
        body: "{}",
      }), env as never);
    expect(cruzado.status).toBe(403);
    const proprio = await pedir(`/api/cacador/tarefas/${tarefa.id}/confirmar-login`,
      "comercial", "POST", {});
    expect(proprio.status).toBe(200);
  });
});
