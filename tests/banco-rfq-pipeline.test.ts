import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste, emailDoTokenTeste } from "./sessao-teste";

/**
 * RFQs e Pipeline compartilhados com D1 local de verdade (SQLite com as
 * mesmas migrations) e tokens fictícios por papel. Nomes e e-mails são
 * fictícios; nenhum dado real entra.
 */

const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);

function gerarChave() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
  return { kid: "chave-teste", privateKey, publica: { kid: "chave-teste", kty: "RSA", n: jwk.n, e: jwk.e } };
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

const PAPEIS = ["diretora", "comercial", "processos", "estagiaria"] as const;

describe("RFQs e Pipeline compartilhados no banco", () => {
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
    return { status: resposta.status, corpo: (await resposta.json()) as Record<string, never> };
  }

  const como = (papel: string) => token(`${papel}@exemplo.test`);

  async function criarRfq(papel = "comercial", extra: Record<string, unknown> = {}) {
    const resposta = await pedir("/api/rfqs", {
      metodo: "POST",
      token: como(papel),
      corpo: {
        chaveEnvio: randomUUID(),
        conta: "PRIO",
        titulo: "Iluminação de área classificada",
        referencia: "7004/2027",
        prazo: "04/01/2027",
        texto: "luminária para atmosfera explosiva",
        exclusiva: false,
        ...extra,
      },
    });
    expect(resposta.status).toBe(201);
    return (resposta.corpo as unknown as { item: Record<string, never> }).item;
  }

  async function criarOportunidade(papel = "comercial", extra: Record<string, unknown> = {}) {
    const resposta = await pedir("/api/oportunidades", {
      metodo: "POST",
      token: como(papel),
      corpo: {
        chaveEnvio: randomUUID(),
        conta: "PRIO",
        titulo: "Oportunidade de exemplo",
        estagio: "qualificacao",
        valorBrl: 100000,
        probabilidade: 0.5,
        exclusivaFrictape: false,
        proximaAcao: "ligar",
        followUpDate: "2027-01-10",
        ...extra,
      },
    });
    expect(resposta.status).toBe(201);
    return (resposta.corpo as unknown as { item: Record<string, never> }).item;
  }

  it("toda a equipe ativa vê as mesmas RFQs e oportunidades, com autoria do servidor", async () => {
    const rfq = await criarRfq("comercial", {
      criadoPorNome: "Forjado", criadoPorId: "forjado", criadoEm: "2000-01-01",
      products: ["Frictape"],
    });
    expect(rfq).toMatchObject({
      criadoPorNome: "Pessoa comercial",
      products: ["Wolf Safety"],
    });
    expect(rfq.criadoEm).not.toContain("2000");
    await criarOportunidade("processos");
    for (const papel of [...PAPEIS, "admin"]) {
      const lista = await pedir("/api/rfqs", { token: como(papel) });
      expect((lista.corpo as unknown as { itens: unknown[] }).itens).toHaveLength(1);
      const pipeline = await pedir("/api/oportunidades", { token: como(papel) });
      expect((pipeline.corpo as unknown as { itens: unknown[] }).itens).toHaveLength(1);
    }
  });

  it("lista não traz o texto completo da RFQ; a edição traz", async () => {
    const rfq = await criarRfq("comercial", { texto: "TEXTO-LONGO-EXEMPLO" });
    const lista = await pedir("/api/rfqs", { token: como("comercial") });
    expect(JSON.stringify(lista.corpo)).not.toContain("TEXTO-LONGO-EXEMPLO");
    const detalhe = await pedir(`/api/rfqs/${rfq.id}`, { token: como("comercial") });
    expect(JSON.stringify(detalhe.corpo)).toContain("TEXTO-LONGO-EXEMPLO");
  });

  it("quem não vê margem recebe a permissão falsa e nenhuma estratégia na resposta", async () => {
    await criarRfq();
    for (const papel of ["processos", "estagiaria"]) {
      const lista = await pedir("/api/rfqs", { token: como(papel) });
      expect(lista.corpo).toMatchObject({ permissoes: { verMargem: false } });
      expect(JSON.stringify(lista.corpo)).not.toContain("marginStrategy");
      expect(JSON.stringify(lista.corpo)).not.toContain("estratégia de margem");
    }
    const comercial = await pedir("/api/rfqs", { token: como("comercial") });
    expect(comercial.corpo).toMatchObject({ permissoes: { verMargem: true } });
  });

  it("cada papel cria e edita; apagar próprio e de outro segue o papel", async () => {
    for (const papel of PAPEIS) {
      const rfq = await criarRfq(papel, { titulo: `RFQ de ${papel}` });
      const edicao = await pedir(`/api/rfqs/${rfq.id}`, {
        metodo: "PATCH",
        token: como(papel),
        corpo: {
          conta: "PRIO", titulo: `RFQ de ${papel} editada`, referencia: "", prazo: "",
          texto: "", exclusiva: false, versao: rfq.versao,
        },
      });
      expect(edicao.status).toBe(200);
    }
    // Comercial apaga o próprio, não o de outro; estagiária não apaga;
    // diretora e administrador apagam de qualquer um.
    const doComercial = await criarRfq("comercial", { titulo: "Apagar próprio" });
    const doOutro = await criarRfq("comercial2", { titulo: "Apagar de outro" });
    const semPermissao = await pedir(`/api/rfqs/${doOutro.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: doOutro.versao },
    });
    expect(semPermissao.status).toBe(403);
    const estagiaria = await pedir(`/api/rfqs/${doComercial.id}`, {
      metodo: "DELETE", token: como("estagiaria"), corpo: { versao: doComercial.versao },
    });
    expect(estagiaria.status).toBe(403);
    const proprio = await pedir(`/api/rfqs/${doComercial.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: doComercial.versao },
    });
    expect(proprio.status).toBe(200);
    const diretora = await pedir(`/api/rfqs/${doOutro.id}`, {
      metodo: "DELETE", token: como("diretora"), corpo: { versao: doOutro.versao },
    });
    expect(diretora.status).toBe(200);
  });

  it("apagado some para todos; só administrador e diretora veem apagados e recuperam", async () => {
    const opp = await criarOportunidade("comercial");
    await pedir(`/api/oportunidades/${opp.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: opp.versao },
    });
    for (const papel of ["comercial", "processos", "estagiaria"]) {
      const lista = await pedir("/api/oportunidades", { token: como(papel) });
      expect((lista.corpo as unknown as { itens: unknown[] }).itens).toHaveLength(0);
      expect(lista.corpo).not.toHaveProperty("apagados");
      const recuperar = await pedir(`/api/oportunidades/${opp.id}/restaurar`, {
        metodo: "POST", token: como(papel), corpo: {},
      });
      expect(recuperar.status).toBe(403);
    }
    const listaDiretora = await pedir("/api/oportunidades", { token: como("diretora") });
    const apagados = (listaDiretora.corpo as unknown as { apagados: Record<string, never>[] }).apagados;
    expect(apagados).toHaveLength(1);
    expect(apagados[0]).toMatchObject({ apagadoPorNome: "Pessoa comercial" });
    expect(apagados[0].apagadoEm).toBeTruthy();
    const recuperada = await pedir(`/api/oportunidades/${opp.id}/restaurar`, {
      metodo: "POST", token: como("diretora"), corpo: {},
    });
    expect(recuperada.status).toBe(200);
    const lista = await pedir("/api/oportunidades", { token: como("comercial") });
    expect((lista.corpo as unknown as { itens: unknown[] }).itens).toHaveLength(1);
  });

  it("conflito de edição avisa com a versão atual e nada é sobrescrito", async () => {
    const opp = await criarOportunidade("comercial");
    const primeira = await pedir(`/api/oportunidades/${opp.id}`, {
      metodo: "PATCH", token: como("comercial"),
      corpo: {
        conta: "PRIO", titulo: "Oportunidade de exemplo", estagio: "proposta",
        valorBrl: 100000, probabilidade: 0.5, exclusivaFrictape: false,
        proximaAcao: "ligar", followUpDate: "2027-01-10", versao: opp.versao,
      },
    });
    expect(primeira.status).toBe(200);
    const segunda = await pedir(`/api/oportunidades/${opp.id}`, {
      metodo: "PATCH", token: como("diretora"),
      corpo: {
        conta: "PRIO", titulo: "Título sobrescrito", estagio: "negociacao",
        valorBrl: 1, probabilidade: 0.1, exclusivaFrictape: false,
        proximaAcao: "", followUpDate: "", versao: opp.versao,
      },
    });
    expect(segunda.status).toBe(409);
    expect(segunda.corpo).toMatchObject({
      conflito: true,
      atual: { stage: "proposta", title: "Oportunidade de exemplo" },
    });
    const lista = await pedir("/api/oportunidades", { token: como("comercial") });
    const itens = (lista.corpo as unknown as { itens: Record<string, never>[] }).itens;
    expect(itens[0]).toMatchObject({ stage: "proposta", title: "Oportunidade de exemplo" });
  });

  it("editar item apagado por outra pessoa avisa quem apagou", async () => {
    const rfq = await criarRfq("comercial");
    await pedir(`/api/rfqs/${rfq.id}`, {
      metodo: "DELETE", token: como("diretora"), corpo: { versao: rfq.versao },
    });
    const edicao = await pedir(`/api/rfqs/${rfq.id}`, {
      metodo: "PATCH", token: como("comercial"),
      corpo: {
        conta: "PRIO", titulo: "Editada depois", referencia: "", prazo: "",
        texto: "", exclusiva: false, versao: rfq.versao,
      },
    });
    expect(edicao.status).toBe(410);
    expect(JSON.stringify(edicao.corpo)).toContain("Pessoa diretora");
  });

  it("exclusividade vale ao criar e ao editar, com produtos calculados no servidor", async () => {
    const exclusiva = await pedir("/api/rfqs", {
      metodo: "POST", token: como("comercial"),
      corpo: {
        chaveEnvio: randomUUID(), conta: "MODEC", titulo: "Rede de helideque",
        referencia: "", prazo: "", texto: "helideck", exclusiva: false,
      },
    });
    expect(exclusiva.status).toBe(422);
    const rfq = await criarRfq("comercial", {
      conta: "PRIO", titulo: "Rede de helideque e iluminação", texto: "helideck e luminária",
    });
    expect(rfq.products).toEqual(expect.arrayContaining(["Frictape", "Wolf Safety"]));
    // Trocar a conta para single-source reavalia: Frictape sai, o resto fica.
    const edicao = await pedir(`/api/rfqs/${rfq.id}`, {
      metodo: "PATCH", token: como("comercial"),
      corpo: {
        conta: "MODEC", titulo: "Rede de helideque e iluminação", referencia: "",
        prazo: "", texto: "helideck e luminária", exclusiva: false,
        versao: rfq.versao, products: ["Frictape"],
      },
    });
    expect(edicao.status).toBe(200);
    expect(edicao.corpo).toMatchObject({ item: { products: ["Wolf Safety"] } });
    expect(JSON.stringify(edicao.corpo)).toContain("Frictape ficou fora");
    // Editar até virar exclusiva pura é recusado e não grava.
    const pura = await pedir(`/api/rfqs/${rfq.id}`, {
      metodo: "PATCH", token: como("comercial"),
      corpo: {
        conta: "MODEC", titulo: "Rede de helideque", referencia: "", prazo: "",
        texto: "helideck", exclusiva: false,
        versao: (edicao.corpo as unknown as { item: { versao: number } }).item.versao,
      },
    });
    expect(pura.status).toBe(422);
  });

  it("valor, probabilidade e estágio são validados no servidor", async () => {
    for (const extra of [
      { valorBrl: -1 },
      { valorBrl: "100000" },
      { probabilidade: 1.5 },
      { probabilidade: -0.1 },
      { estagio: "etapa-inventada" },
    ]) {
      const resposta = await pedir("/api/oportunidades", {
        metodo: "POST", token: como("comercial"),
        corpo: {
          chaveEnvio: randomUUID(), conta: "PRIO", titulo: "Inválida",
          estagio: "qualificacao", valorBrl: null, probabilidade: null,
          exclusivaFrictape: false, proximaAcao: "", followUpDate: "", ...extra,
        },
      });
      expect(resposta.status).toBe(400);
    }
    const vazios = await criarOportunidade("comercial", { valorBrl: null, probabilidade: null });
    expect(vazios).toMatchObject({ valueBrl: null, probability: null });
  });

  it("repetir o envio com a mesma chave não duplica", async () => {
    const chaveEnvio = randomUUID();
    const primeira = await criarRfq("comercial", { chaveEnvio });
    const repetida = await pedir("/api/rfqs", {
      metodo: "POST", token: como("comercial"),
      corpo: {
        chaveEnvio, conta: "PRIO", titulo: "Iluminação de área classificada",
        referencia: "7004/2027", prazo: "04/01/2027",
        texto: "luminária para atmosfera explosiva", exclusiva: false,
      },
    });
    expect(repetida.status).toBe(200);
    expect(repetida.corpo).toMatchObject({ repetido: true, item: { id: primeira.id } });
    const lista = await pedir("/api/rfqs", { token: como("comercial") });
    expect((lista.corpo as unknown as { itens: unknown[] }).itens).toHaveLength(1);
  });

  it("texto de 100 mil caracteres passa; acima disso avisa sem cortar nem salvar", async () => {
    const noLimite = await criarRfq("comercial", {
      titulo: "Texto no limite", texto: "a".repeat(100_000),
    });
    expect(noLimite.id).toBeTruthy();
    const acima = await pedir("/api/rfqs", {
      metodo: "POST", token: como("comercial"),
      corpo: {
        chaveEnvio: randomUUID(), conta: "PRIO", titulo: "Texto acima",
        referencia: "", prazo: "", texto: "a".repeat(100_001), exclusiva: false,
      },
    });
    expect(acima.status).toBe(413);
    expect(JSON.stringify(acima.corpo)).toContain("100000");
    const lista = await pedir("/api/rfqs", { token: como("comercial") });
    expect((lista.corpo as unknown as { itens: unknown[] }).itens).toHaveLength(1);
  });

  it("exclusiva que não é verdadeiro nem falso é recusada ao salvar e na prévia", async () => {
    const salvar = await pedir("/api/rfqs", {
      metodo: "POST", token: como("comercial"),
      corpo: {
        chaveEnvio: randomUUID(), conta: "PRIO", titulo: "Iluminação",
        referencia: "", prazo: "", texto: "luminária", exclusiva: "sim",
      },
    });
    expect(salvar.status).toBe(400);
    const previa = await pedir("/api/rfq/avaliar", {
      metodo: "POST", token: como("comercial"),
      corpo: { conta: "PRIO", titulo: "Iluminação", texto: "luminária", exclusiva: "sim" },
    });
    expect(previa.status).toBe(400);
  });

  it("caracteres especiais sobrevivem à ida e volta", async () => {
    const rfq = await criarRfq("comercial", {
      conta: "Petróleo & Gás 100%", titulo: "Rede #1 <helideque> \"aspas\"",
      texto: "linha 1\nlinha 2 · çãõ é",
    });
    const detalhe = await pedir(`/api/rfqs/${rfq.id}`, { token: como("comercial") });
    expect(detalhe.corpo).toMatchObject({
      item: { accountName: "Petróleo & Gás 100%", text: "linha 1\nlinha 2 · çãõ é" },
    });
  });

  it("nome do autor continua aparecendo depois de desativar a pessoa", async () => {
    const rfq = await criarRfq("comercial");
    const pessoas = await pedir("/api/pessoas", { token: token("admin@exemplo.test") });
    const comercial = (pessoas.corpo as unknown as { pessoas: { id: string; email: string }[] })
      .pessoas.find((pessoa) => pessoa.email === "comercial@exemplo.test");
    await pedir(`/api/pessoas/${comercial?.id}`, {
      metodo: "PATCH", token: token("admin@exemplo.test"), corpo: { ativo: false },
    });
    const lista = await pedir("/api/rfqs", { token: como("diretora") });
    const itens = (lista.corpo as unknown as { itens: Record<string, never>[] }).itens;
    expect(itens.find((item) => item.id === rfq.id)).toMatchObject({
      criadoPorNome: "Pessoa comercial",
    });
    const negado = await pedir("/api/rfqs", { token: como("comercial") });
    expect(negado.status).toBe(403);
  });

  it("repetir envio com conteúdo diferente não confirma o item antigo", async () => {
    const chaveEnvio = randomUUID();
    const primeira = await criarOportunidade("comercial", { chaveEnvio, valorBrl: 100000 });
    const mudada = await pedir("/api/oportunidades", {
      metodo: "POST", token: como("comercial"),
      corpo: {
        chaveEnvio, conta: "PRIO", titulo: "Oportunidade de exemplo",
        estagio: "qualificacao", valorBrl: 150000, probabilidade: 0.5,
        exclusivaFrictape: false, proximaAcao: "ligar", followUpDate: "2027-01-10",
      },
    });
    expect(mudada.status).toBe(409);
    expect(mudada.corpo).toMatchObject({
      repetidoDiferente: true, atual: { id: primeira.id, valueBrl: 100000 },
    });
    expect(JSON.stringify(mudada.corpo)).toContain("primeiro envio já tinha sido gravado");
    const lista = await pedir("/api/oportunidades", { token: como("comercial") });
    const itens = (lista.corpo as unknown as { itens: Record<string, never>[] }).itens;
    expect(itens).toHaveLength(1);
    expect(itens[0]).toMatchObject({ valueBrl: 100000 });
    // Chave de outra pessoa: recusa sem devolver o item.
    const outra = await pedir("/api/oportunidades", {
      metodo: "POST", token: como("comercial2"),
      corpo: {
        chaveEnvio, conta: "PRIO", titulo: "Oportunidade de exemplo",
        estagio: "qualificacao", valorBrl: 100000, probabilidade: 0.5,
        exclusivaFrictape: false, proximaAcao: "ligar", followUpDate: "2027-01-10",
      },
    });
    expect(outra.status).toBe(409);
    expect(outra.corpo).not.toHaveProperty("atual");
    expect(outra.corpo).not.toHaveProperty("item");
    expect(JSON.stringify(outra.corpo)).not.toContain("Oportunidade de exemplo");
  });

  it("repetir envio de item já apagado não confirma como salvo", async () => {
    const chaveEnvio = randomUUID();
    const opp = await criarOportunidade("comercial", { chaveEnvio });
    await pedir(`/api/oportunidades/${opp.id}`, {
      metodo: "DELETE", token: como("comercial"), corpo: { versao: opp.versao },
    });
    const repetida = await pedir("/api/oportunidades", {
      metodo: "POST", token: como("comercial"),
      corpo: {
        chaveEnvio, conta: "PRIO", titulo: "Oportunidade de exemplo",
        estagio: "qualificacao", valorBrl: 100000, probabilidade: 0.5,
        exclusivaFrictape: false, proximaAcao: "ligar", followUpDate: "2027-01-10",
      },
    });
    expect(repetida.status).toBe(410);
    expect(repetida.corpo).not.toHaveProperty("item");
    expect(repetida.corpo).not.toHaveProperty("atual");
  });

  it("conteúdo de item apagado só volta para quem pode recuperar", async () => {
    const rfq = await criarRfq("comercial", { texto: "TEXTO-APAGADO-EXEMPLO" });
    await pedir(`/api/rfqs/${rfq.id}`, {
      metodo: "DELETE", token: como("diretora"), corpo: { versao: rfq.versao },
    });
    for (const metodo of ["GET", "PATCH", "DELETE"]) {
      const resposta = await pedir(`/api/rfqs/${rfq.id}`, {
        metodo, token: como("comercial"),
        corpo: metodo === "GET" ? undefined : {
          conta: "PRIO", titulo: "Editada", referencia: "", prazo: "",
          texto: "novo", exclusiva: false, versao: 2,
        },
      });
      expect(resposta.status).toBe(410);
      expect(resposta.corpo).not.toHaveProperty("atual");
      expect(JSON.stringify(resposta.corpo)).not.toContain("TEXTO-APAGADO-EXEMPLO");
    }
    const diretora = await pedir(`/api/rfqs/${rfq.id}`, { token: como("diretora") });
    expect(diretora.status).toBe(200);
    expect(JSON.stringify(diretora.corpo)).toContain("TEXTO-APAGADO-EXEMPLO");
    const edicaoDiretora = await pedir(`/api/rfqs/${rfq.id}`, {
      metodo: "PATCH", token: como("diretora"),
      corpo: {
        conta: "PRIO", titulo: "Editada", referencia: "", prazo: "",
        texto: "novo", exclusiva: false, versao: 2,
      },
    });
    expect(edicaoDiretora.status).toBe(410);
    expect(JSON.stringify(edicaoDiretora.corpo)).toContain("TEXTO-APAGADO-EXEMPLO");
  });

  it("trocar só o estágio não altera probabilidade nem valor", async () => {
    const opp = await criarOportunidade("comercial", {
      probabilidade: 0.33333, valorBrl: 123456.78,
    });
    const troca = await pedir(`/api/oportunidades/${opp.id}`, {
      metodo: "PATCH", token: como("comercial"),
      corpo: { estagio: "proposta", versao: opp.versao },
    });
    expect(troca.status).toBe(200);
    expect(troca.corpo).toMatchObject({
      item: { stage: "proposta", probability: 0.33333, valueBrl: 123456.78 },
    });
    const conflito = await pedir(`/api/oportunidades/${opp.id}`, {
      metodo: "PATCH", token: como("comercial"),
      corpo: { estagio: "negociacao", versao: opp.versao },
    });
    expect(conflito.status).toBe(409);
    expect(conflito.corpo).toMatchObject({ conflito: true, atual: { stage: "proposta" } });
  });

  it("follow-up precisa ser data real e endereço malformado não vira erro interno", async () => {
    for (const followUpDate of ["2026-99-99", "2026-02-30", "2026-13-01"]) {
      const resposta = await pedir("/api/oportunidades", {
        metodo: "POST", token: como("comercial"),
        corpo: {
          chaveEnvio: randomUUID(), conta: "PRIO", titulo: "Data inválida",
          estagio: "qualificacao", valorBrl: null, probabilidade: null,
          exclusivaFrictape: false, proximaAcao: "", followUpDate,
        },
      });
      expect(resposta.status).toBe(400);
    }
    const malformado = await pedir("/api/rfqs/%zz", { token: como("comercial") });
    expect([400, 404]).toContain(malformado.status);
  });
});
