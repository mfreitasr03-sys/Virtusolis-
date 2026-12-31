import { generateKeyPairSync, createHash, createSign, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste, emailDoTokenTeste } from "./sessao-teste";

/**
 * Identidade e papéis com D1 local de verdade (SQLite executando a mesma
 * migration) e token assinado por chave gerada na hora. Nomes e e-mails
 * são fictícios. A configuração local aponta ACCESS_CERTS_URL para a
 * chave de teste, como manda o desenho: sem atalho no código do Worker.
 */

const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);
const URL_CHAVES = "http://127.0.0.1:3101/certs";

function gerarChave(kid: string) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
  return { kid, privateKey, publica: { kid, kty: "RSA", n: jwk.n, e: jwk.e } };
}

type Chave = ReturnType<typeof gerarChave>;

function assinar(
  chave: Chave,
  dados: Record<string, unknown>,
  cabecalho: Record<string, unknown> = {},
): string {
  const codificar = (valor: unknown) =>
    Buffer.from(JSON.stringify(valor)).toString("base64url");
  const corpo = `${codificar({ alg: "RS256", kid: chave.kid, typ: "JWT", ...cabecalho })}.${codificar(dados)}`;
  if (cabecalho.alg === "none") return `${corpo}.`;
  const assinatura = createSign("RSA-SHA256").update(corpo).sign(chave.privateKey);
  return `${corpo}.${assinatura.toString("base64url")}`;
}

function tokenPara(chave: Chave, email: string, extra: Record<string, unknown> = {}): string {
  const agora = Math.floor(Date.now() / 1000);
  return assinar(chave, {
    iss: `https://${EQUIPE}`,
    aud: AUD,
    exp: agora + 3600,
    iat: agora,
    email,
    ...extra,
  });
}

/** Adaptador mínimo da interface D1 sobre SQLite local, para teste. */
function bancoLocal(comMigration = true) {
  const banco = new DatabaseSync(":memory:");
  if (comMigration) {
    for (const migration of [
      "0001_pessoas", "0002_rfqs_pipeline", "0003_workspace",
      "0004_backup", "0005_radar", "0006_vinculos_autor", "0011_cotacoes", "0012_cotacoes_mutacao", "0013_auth_propria", "0014_auth_tabelas", "0015_tentativas_auth", "0016_totp", "0017_totp_correcoes",
    ]) {
      banco.exec(readFileSync(`migrations/${migration}.sql`, "utf8"));
    }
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
  };
}

describe("identidade, papéis e banco", () => {
  let chave: Chave;
  let banco: ReturnType<typeof bancoLocal>;
  let chavesPublicadas: unknown;
  let env: Record<string, unknown>;

  beforeEach(() => {
    chave = gerarChave("chave-1");
    banco = bancoLocal();
    chavesPublicadas = { keys: [chave.publica] };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        if (chavesPublicadas === null) throw new Error("sem rede");
        return new Response(JSON.stringify(chavesPublicadas), { status: 200 });
      }),
    );
    env = {
      DB: banco,
      ACCESS_TEAM_DOMAIN: EQUIPE,
      ACCESS_AUD: AUD,
      PRIMEIRO_ADMIN_EMAIL: "admin@exemplo.test",
      TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres",
      ACCESS_CERTS_URL: `${URL_CHAVES}?caso=${randomUUID()}`,
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function pedir(
    caminho: string,
    opcoes: { metodo?: string; token?: string; access?: boolean; corpo?: unknown; cabecalhos?: Record<string, string> } = {},
    ambiente: Record<string, unknown> = env,
    ctx?: Record<string, unknown>,
  ) {
    const request = new Request(`https://sistema.exemplo.test${caminho}`, {
      method: opcoes.metodo ?? "GET",
      headers: {
        ...(opcoes.token ? (opcoes.access
          ? { "cf-access-jwt-assertion": opcoes.token }
          : { cookie: cookieSessaoTeste(banco.banco, emailDoTokenTeste(opcoes.token), "admin@exemplo.test") }) : {}),
        ...(opcoes.corpo !== undefined
          ? { "content-type": "application/json", origin: "https://sistema.exemplo.test" }
          : {}),
        ...opcoes.cabecalhos,
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    });
    const resposta = await worker.fetch(request, ambiente as never, ctx as never);
    return { status: resposta.status, corpo: (await resposta.json()) as Record<string, never> };
  }

  const tokenAdmin = () => tokenPara(chave, "admin@exemplo.test");

  async function cadastrar(email: string, papel: string, nome = "Pessoa Exemplo") {
    const resposta = await pedir("/api/pessoas", {
      metodo: "POST",
      token: tokenAdmin(),
      corpo: { nome, email, papel },
    });
    expect(resposta.status).toBe(201);
    return resposta.corpo as unknown as { id: string };
  }

  it("primeiro administrador nasce da configuração e vê quem está conectado", async () => {
    const eu = await pedir("/api/eu", { token: tokenAdmin() });
    expect(eu.corpo).toMatchObject({
      estado: "ok",
      pessoa: { email: "admin@exemplo.test", papel: "administrador" },
    });
  });

  it("mudar a configuração depois não dá poder a ninguém", async () => {
    await pedir("/api/eu", { token: tokenAdmin() });
    const outroEnv = { ...env, PRIMEIRO_ADMIN_EMAIL: "outra@exemplo.test" };
    const eu = await pedir(
      "/api/eu",
      { access: true, token: tokenPara(chave, "outra@exemplo.test") },
      outroEnv,
    );
    expect(eu.corpo).toMatchObject({ estado: "sem-cadastro" });
  });

  it("login sem cadastro não acessa e recebe aviso claro", async () => {
    const eu = await pedir("/api/eu", { access: true, token: tokenPara(chave, "ninguem@exemplo.test") });
    expect(eu.corpo).toMatchObject({ estado: "sem-cadastro" });
    const pessoas = await pedir("/api/pessoas", {
      access: true, token: tokenPara(chave, "ninguem@exemplo.test"),
    });
    expect(pessoas.status).toBe(403);
  });

  it("desativar corta o acesso na próxima ação", async () => {
    const pessoa = await cadastrar("comercial@exemplo.test", "comercial");
    const antes = await pedir("/api/eu", { token: tokenPara(chave, "comercial@exemplo.test") });
    expect(antes.corpo).toMatchObject({ estado: "ok" });
    await pedir(`/api/pessoas/${pessoa.id}`, {
      metodo: "PATCH",
      token: tokenAdmin(),
      corpo: { ativo: false },
    });
    const depois = await pedir("/api/eu", { token: tokenPara(chave, "comercial@exemplo.test") });
    expect(depois.corpo).toMatchObject({ estado: "desativada" });
  });

  it("token vencido, emissor errado, destino errado e assinatura de outra chave são negados", async () => {
    const agora = Math.floor(Date.now() / 1000);
    const outraChave = gerarChave("chave-1");
    for (const token of [
      tokenPara(chave, "admin@exemplo.test", { exp: agora - 10 }),
      tokenPara(chave, "admin@exemplo.test", { iss: "https://outra.cloudflareaccess.com" }),
      tokenPara(chave, "admin@exemplo.test", { aud: "outro-destino" }),
      tokenPara(outraChave, "admin@exemplo.test"),
    ]) {
      const eu = await pedir("/api/eu", { token, access: true });
      expect(eu.corpo).toMatchObject({ estado: "sem-identidade" });
    }
  });

  it("algoritmo trocado e token sem assinatura são negados", async () => {
    const agora = Math.floor(Date.now() / 1000);
    const dados = {
      iss: `https://${EQUIPE}`,
      aud: AUD,
      exp: agora + 3600,
      email: "admin@exemplo.test",
    };
    for (const token of [
      assinar(chave, dados, { alg: "none" }),
      assinar(chave, dados, { alg: "HS256" }),
      `${assinar(chave, dados).split(".").slice(0, 2).join(".")}.`,
    ]) {
      const eu = await pedir("/api/eu", { token, access: true });
      expect(eu.corpo).toMatchObject({ estado: "sem-identidade" });
    }
  });

  it("e-mail forjado no cabeçalho, sem token, não vira identidade", async () => {
    const eu = await pedir("/api/eu", {
      cabecalhos: { "cf-access-authenticated-user-email": "admin@exemplo.test" },
    });
    expect(eu.corpo).toMatchObject({ estado: "sem-identidade" });
  });

  it("sem configuração do Access, token dele não entra e API nega", async () => {
    const semConfig = { DB: banco, TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres" };
    const eu = await pedir("/api/eu", { access: true, token: tokenAdmin() }, semConfig);
    expect(eu.corpo).toMatchObject({ estado: "sem-identidade" });
    const pessoas = await pedir("/api/pessoas", { access: true, token: tokenAdmin() }, semConfig);
    expect(pessoas.status).toBe(401);
  });

  it("chaves públicas ilegíveis negam o acesso", async () => {
    chavesPublicadas = null;
    const eu = await pedir("/api/eu", { access: true, token: tokenAdmin() });
    expect(eu.corpo).toMatchObject({ estado: "sem-identidade" });
  });

  it("diagnóstico informa motivo fixo e presença do Access sem devolver valores", async () => {
    const agora = Math.floor(Date.now() / 1000);
    const dados = { iss: `https://${EQUIPE}`, aud: AUD, exp: agora + 3600, email: "admin@exemplo.test" };
    const casos: [string, string | undefined, Record<string, unknown>, Record<string, unknown> | undefined][] = [
      ["sem-cabecalho", undefined, env, undefined],
      ["formato", "token-invalido", env, undefined],
      ["algoritmo", assinar(chave, dados, { alg: "HS256" }), env, undefined],
      ["emissor-diferente", tokenPara(chave, dados.email, { iss: "https://outra.cloudflareaccess.com" }), env, undefined],
      ["destino-diferente", tokenPara(chave, dados.email, { aud: "outro" }), env, undefined],
      ["expirado", tokenPara(chave, dados.email, { exp: agora - 1 }), env, undefined],
      ["chave-nao-encontrada", assinar(gerarChave("desconhecida"), dados), env, undefined],
      ["assinatura-invalida", tokenPara(gerarChave("chave-1"), dados.email), env, undefined],
      ["sem-email", assinar(chave, { iss: dados.iss, aud: AUD, exp: dados.exp }), env, undefined],
      ["variavel-invalida", tokenAdmin(), { ...env, ACCESS_TEAM_DOMAIN: `https://${EQUIPE}/` }, undefined],
    ];
    for (const [motivo, token, ambiente, ctx] of casos) {
      const eu = await pedir("/api/eu", token ? { token, access: true } : {}, ambiente, ctx);
      expect(eu.corpo).toMatchObject({
        estado: motivo === "variavel-invalida" ? "configuracao-invalida" : "sem-identidade",
        diagnostico: {
          motivo,
          cabecalhoAccessChegou: Boolean(token),
          ctxAccessExiste: false,
          ctxAccessAudConfere: false,
        },
      });
      expect(JSON.stringify(eu.corpo)).not.toContain(EQUIPE);
      expect(JSON.stringify(eu.corpo)).not.toContain(AUD);
      expect(JSON.stringify(eu.corpo)).not.toContain(dados.email);
      if (token) expect(JSON.stringify(eu.corpo)).not.toContain(token);
    }
    for (const audInvalido of [" aud ", AUD.slice(1), `${AUD}0`, `${AUD.slice(0, 63)}g`, AUD.toUpperCase()]) {
      const variavel = await pedir("/api/eu", { access: true, token: tokenAdmin() }, { ...env, ACCESS_AUD: audInvalido });
      expect(variavel.corpo).toMatchObject({
        estado: "configuracao-invalida",
        diagnostico: { motivo: "variavel-invalida", variavel: "ACCESS_AUD" },
      });
      expect(JSON.stringify(variavel.corpo)).not.toContain(audInvalido);
    }
    const comCtx = await pedir("/api/eu", {}, env, { access: { aud: AUD } });
    expect(comCtx.corpo).toMatchObject({
      diagnostico: { motivo: "sem-cabecalho", cabecalhoAccessChegou: false, ctxAccessExiste: true, ctxAccessAudConfere: true },
    });
    expect(JSON.stringify(comCtx.corpo)).not.toContain(AUD);
    const ctxAudErrada = await pedir("/api/eu", {}, env, { access: { aud: "outra" } });
    expect(ctxAudErrada.corpo).toMatchObject({
      diagnostico: { ctxAccessExiste: true, ctxAccessAudConfere: false },
    });
  });

  it("destino diferente compara hashes curtos e tamanhos sem devolver os AUDs", async () => {
    const audsComprovante = ["aud-ficticio-um", "aud-ficticio-dois-mais-longo"];
    const hashCurto = (valor: string) =>
      createHash("sha256").update(valor).digest("hex").slice(0, 8);
    const eu = await pedir("/api/eu", {
      access: true, token: tokenPara(chave, "admin@exemplo.test", { aud: audsComprovante }),
    });
    expect(eu.corpo).toMatchObject({
      estado: "sem-identidade",
      diagnostico: {
        motivo: "destino-diferente",
        audComprovante: audsComprovante.map(hashCurto),
        audSecret: hashCurto(AUD),
        tamanhoAudSecret: AUD.length,
        tamanhoAudComprovante: audsComprovante.map((aud) => aud.length),
      },
    });
    const resposta = JSON.stringify(eu.corpo);
    for (const valor of [AUD, ...audsComprovante]) expect(resposta).not.toContain(valor);

    const outroMotivo = await pedir("/api/eu", {
      access: true, token: tokenPara(chave, "admin@exemplo.test", { iss: "https://outra.cloudflareaccess.com" }),
    });
    const diagnosticoOutro = (outroMotivo.corpo as unknown as { diagnostico: Record<string, unknown> }).diagnostico;
    for (const campo of ["audComprovante", "audSecret", "tamanhoAudSecret", "tamanhoAudComprovante"]) {
      expect(diagnosticoOutro).not.toHaveProperty(campo);
    }

    const unico = await pedir("/api/eu", {
      access: true, token: tokenPara(chave, "admin@exemplo.test", { aud: "aud-ficticio-unico" }),
    });
    expect(unico.corpo).toMatchObject({
      diagnostico: {
        audComprovante: [hashCurto("aud-ficticio-unico")],
        tamanhoAudComprovante: ["aud-ficticio-unico".length],
      },
    });
    const comCorreto = await pedir("/api/eu", {
      access: true, token: tokenPara(chave, "admin@exemplo.test", { aud: ["aud-ficticio-um", AUD] }),
    });
    // Access válido não contorna a verificação em duas etapas.
    expect(comCorreto.corpo).toMatchObject({ estado: "totp-necessario" });
  });

  it("troca periódica de chaves não derruba o acesso", async () => {
    await pedir("/api/eu", { access: true, token: tokenAdmin() });
    const chaveNova = gerarChave("chave-2");
    chavesPublicadas = { keys: [chaveNova.publica] };
    const eu = await pedir("/api/eu", { access: true, token: tokenPara(chaveNova, "admin@exemplo.test") });
    expect(eu.corpo).toMatchObject({ estado: "totp-necessario" });
  });

  it("cada papel recebe as permissões decididas no servidor", async () => {
    const esperado: Record<string, Record<string, unknown>> = {
      diretora: { verMargem: true, verContatos: true, apagar: "tudo", restaurar: true, gerenciarPessoas: false },
      comercial: { verMargem: true, verContatos: true, apagar: "proprio", gerenciarPessoas: false },
      procurement: { verMargem: false, verContatos: false, apagar: "proprio", cacador: "nenhum" },
      processos: { verMargem: false, verContatos: false, apagar: "proprio" },
      estagiaria: { verMargem: false, verContatos: false, apagar: "nada" },
    };
    for (const [papel, permissoes] of Object.entries(esperado)) {
      const email = `${papel}@exemplo.test`;
      await cadastrar(email, papel);
      const eu = await pedir("/api/eu", { token: tokenPara(chave, email) });
      expect(eu.corpo).toMatchObject({ pessoa: { papel, permissoes } });
      const pessoas = await pedir("/api/pessoas", { token: tokenPara(chave, email) });
      expect(pessoas.status).toBe(403);
    }
  });

  it("dois administradores se removendo ao mesmo tempo deixam um administrador ativo", async () => {
    const euAdmin = await pedir("/api/eu", { token: tokenAdmin() });
    const idAdmin = (euAdmin.corpo as unknown as { pessoa: { id: string } }).pessoa.id;
    const segundo = await cadastrar("segundo@exemplo.test", "administrador");
    const [a, b] = await Promise.all([
      pedir(`/api/pessoas/${segundo.id}`, {
        metodo: "PATCH",
        token: tokenAdmin(),
        corpo: { papel: "comercial" },
      }),
      pedir(`/api/pessoas/${idAdmin}`, {
        metodo: "PATCH",
        token: tokenPara(chave, "segundo@exemplo.test"),
        corpo: { papel: "comercial" },
      }),
    ]);
    // Um grava; o outro é recusado (sem poder mais, ou pela trava da
    // própria gravação) e nunca sobra zero administrador.
    expect([a.status, b.status].filter((status) => status === 200)).toHaveLength(1);
    expect([a.status, b.status].some((status) => status === 403 || status === 409)).toBe(true);
    const ativos = banco.banco
      .prepare("SELECT COUNT(*) AS total FROM pessoas WHERE papel = 'administrador' AND ativo = 1")
      .get() as { total: number };
    expect(ativos.total).toBe(1);
  });

  it("último administrador não pode ser desativado nem rebaixado", async () => {
    const euAdmin = await pedir("/api/eu", { token: tokenAdmin() });
    const idAdmin = (euAdmin.corpo as unknown as { pessoa: { id: string } }).pessoa.id;
    for (const corpo of [{ ativo: false }, { papel: "diretora" }]) {
      const resposta = await pedir(`/api/pessoas/${idAdmin}`, {
        metodo: "PATCH",
        token: tokenAdmin(),
        corpo,
      });
      expect(resposta.status).toBe(409);
    }
  });

  it("corrigir o e-mail mantém o id e o login não diferencia maiúsculas", async () => {
    const pessoa = await cadastrar("antes@exemplo.test", "comercial");
    const alterada = await pedir(`/api/pessoas/${pessoa.id}`, {
      metodo: "PATCH",
      token: tokenAdmin(),
      corpo: { email: "Depois@Exemplo.test" },
    });
    expect(alterada.corpo).toMatchObject({ id: pessoa.id, email: "depois@exemplo.test" });
    const eu = await pedir("/api/eu", { token: tokenPara(chave, "DEPOIS@exemplo.test") });
    expect(eu.corpo).toMatchObject({ estado: "ok", pessoa: { id: pessoa.id } });
    const duplicada = await pedir("/api/pessoas", {
      metodo: "POST",
      token: tokenAdmin(),
      corpo: { nome: "Outra", email: "depois@EXEMPLO.test", papel: "processos" },
    });
    expect(duplicada.status).toBe(409);
  });

  it("papel trocado vale no pedido seguinte", async () => {
    const pessoa = await cadastrar("troca@exemplo.test", "administrador");
    const antes = await pedir("/api/pessoas", { token: tokenPara(chave, "troca@exemplo.test") });
    expect(antes.status).toBe(200);
    await pedir(`/api/pessoas/${pessoa.id}`, {
      metodo: "PATCH",
      token: tokenAdmin(),
      corpo: { papel: "estagiaria" },
    });
    const depois = await pedir("/api/pessoas", { token: tokenPara(chave, "troca@exemplo.test") });
    expect(depois.status).toBe(403);
  });

  it("alteração de outro site, sem JSON ou grande demais é recusada", async () => {
    const outroSite = await pedir("/api/pessoas", {
      metodo: "POST",
      token: tokenAdmin(),
      corpo: { nome: "X", email: "x@exemplo.test", papel: "comercial" },
      cabecalhos: { origin: "https://outro.exemplo.test" },
    });
    expect(outroSite.status).toBe(403);
    const semJson = await pedir("/api/pessoas", {
      metodo: "POST",
      token: tokenAdmin(),
      corpo: { nome: "X", email: "x@exemplo.test", papel: "comercial" },
      cabecalhos: { "content-type": "text/plain" },
    });
    expect(semJson.status).toBe(415);
    const grande = await pedir("/api/pessoas", {
      metodo: "POST",
      token: tokenAdmin(),
      corpo: { nome: "X".repeat(20_000), email: "x@exemplo.test", papel: "comercial" },
    });
    expect(grande.status).toBe(413);
  });

  it("rota de API inexistente responde erro em JSON, não uma tela", async () => {
    const resposta = await pedir(`/api/nao-existe-${randomUUID()}`, { token: tokenAdmin() });
    expect(resposta.status).toBe(404);
    expect(resposta.corpo).toHaveProperty("erro");
  });

  it("e-mail repetido é o único erro de banco com esse aviso", async () => {
    await cadastrar("repetido@exemplo.test", "comercial");
    const criar = await pedir("/api/pessoas", {
      metodo: "POST",
      token: tokenAdmin(),
      corpo: { nome: "Outra", email: "REPETIDO@exemplo.test", papel: "processos" },
    });
    expect(criar.status).toBe(409);
    expect(criar.corpo).toMatchObject({ erro: "Já existe uma pessoa com esse e-mail." });
    const outra = await cadastrar("outra@exemplo.test", "processos");
    const alterar = await pedir(`/api/pessoas/${outra.id}`, {
      metodo: "PATCH",
      token: tokenAdmin(),
      corpo: { email: "repetido@exemplo.test" },
    });
    expect(alterar.status).toBe(409);
    expect(alterar.corpo).toMatchObject({ erro: "Já existe uma pessoa com esse e-mail." });
  });

  it("falha do banco que não é e-mail repetido responde genérico, sem detalhe interno", async () => {
    await pedir("/api/eu", { token: tokenAdmin() });
    banco.banco.exec(
      `CREATE TRIGGER falha_exemplo BEFORE INSERT ON pessoas
       WHEN NEW.nome = 'Falha Exemplo'
       BEGIN SELECT RAISE(ABORT, 'limite diario secreto@exemplo.test'); END;
       CREATE TRIGGER falha_exemplo_update BEFORE UPDATE ON pessoas
       WHEN NEW.nome = 'Falha Exemplo'
       BEGIN SELECT RAISE(ABORT, 'limite diario secreto@exemplo.test'); END;`,
    );
    const criar = await pedir("/api/pessoas", {
      metodo: "POST",
      token: tokenAdmin(),
      corpo: { nome: "Falha Exemplo", email: "falha@exemplo.test", papel: "comercial" },
    });
    expect(criar.status).toBe(500);
    expect(JSON.stringify(criar.corpo)).not.toContain("limite");
    expect(JSON.stringify(criar.corpo)).not.toContain("secreto@exemplo.test");
    expect(criar.corpo).not.toMatchObject({ erro: "Já existe uma pessoa com esse e-mail." });
    const pessoa = await cadastrar("alvo@exemplo.test", "comercial");
    const alterar = await pedir(`/api/pessoas/${pessoa.id}`, {
      metodo: "PATCH",
      token: tokenAdmin(),
      corpo: { nome: "Falha Exemplo" },
    });
    expect(alterar.status).toBe(500);
    expect(JSON.stringify(alterar.corpo)).not.toContain("limite");
    expect(JSON.stringify(alterar.corpo)).not.toContain("secreto@exemplo.test");
  });

  it("tabela inexistente e endereço malformado respondem erro em JSON, sem detalhe interno", async () => {
    const semTabela = { ...env, DB: bancoLocal(false) };
    const pessoas = await pedir("/api/pessoas", { access: true, token: tokenAdmin() }, semTabela);
    expect(pessoas.status).toBe(500);
    expect(pessoas.corpo).toHaveProperty("erro");
    expect(JSON.stringify(pessoas.corpo)).not.toContain("no such table");
    const eu = await pedir("/api/eu", { access: true, token: tokenAdmin() }, semTabela);
    expect(eu.status).toBe(500);
    expect(eu.corpo).toHaveProperty("erro");

    const malformado = await pedir("/api/pessoas/%E0%A4%A", {
      metodo: "PATCH",
      token: tokenAdmin(),
      corpo: { ativo: false },
    });
    expect(malformado.status).toBeGreaterThanOrEqual(400);
    expect(malformado.corpo).toHaveProperty("erro");
    expect(JSON.stringify(malformado.corpo)).not.toContain("URI");
  });

  it("ACCESS_CERTS_URL fora do endereço local nega tudo como configuração inválida", async () => {
    for (const url of [
      "https://chaves.exemplo.test/certs",
      "http://192.168.0.10:3101/certs",
      "http://localhost.exemplo.test/certs",
      "nao-e-endereco",
    ]) {
      const ambiente = { ...env, ACCESS_CERTS_URL: url };
      const eu = await pedir("/api/eu", { access: true, token: tokenAdmin() }, ambiente);
      expect(JSON.stringify(eu.corpo)).toContain("Configuração inválida");
      const pessoas = await pedir("/api/pessoas", { access: true, token: tokenAdmin() }, ambiente);
      expect(pessoas.status).toBe(503);
      expect(JSON.stringify(pessoas.corpo)).toContain("Configuração inválida");
    }
    for (const url of ["http://localhost:3101/certs", "http://127.0.0.1:3101/certs"]) {
      const eu = await pedir(
        "/api/eu",
        { access: true, token: tokenAdmin() },
        { ...env, ACCESS_CERTS_URL: `${url}?caso=${randomUUID()}` },
      );
      expect(eu.corpo).toMatchObject({ estado: "totp-necessario" });
    }
  });

  it("alteração guarda quem alterou e quando", async () => {
    const euAdmin = await pedir("/api/eu", { token: tokenAdmin() });
    const idAdmin = (euAdmin.corpo as unknown as { pessoa: { id: string } }).pessoa.id;
    const pessoa = await cadastrar("registro@exemplo.test", "processos");
    const linha = banco.banco
      .prepare("SELECT atualizado_por, atualizado_em FROM pessoas WHERE id = ?")
      .get(pessoa.id) as { atualizado_por: string; atualizado_em: string };
    expect(linha.atualizado_por).toBe(idAdmin);
    expect(Date.parse(linha.atualizado_em)).not.toBeNaN();
  });
});
