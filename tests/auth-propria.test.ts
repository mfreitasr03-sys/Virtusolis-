import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createCipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import worker from "../worker/index";

function banco() {
  const db = new DatabaseSync(":memory:");
  for (const m of ["0001_pessoas","0002_rfqs_pipeline","0003_workspace","0004_backup","0005_radar","0006_vinculos_autor","0011_cotacoes","0012_cotacoes_mutacao", "0013_auth_propria", "0014_auth_tabelas", "0015_tentativas_auth", "0016_totp", "0017_totp_correcoes"])
    db.exec(readFileSync(`migrations/${m}.sql`, "utf8"));
  return { db, prepare(sql: string) { const c = db.prepare(sql); let v: unknown[] = [];
    const st = { bind(...n: unknown[]) { v = n; return st; },
      async first<T>() { return (c.get(...(v as never[])) as T) ?? null; },
      async all<T>() { return { results: c.all(...(v as never[])) as T[] }; },
      async run() { const r = c.run(...(v as never[])); return { meta: { changes: Number(r.changes) } }; } };
    return st; },
    async batch(sts: { run(): Promise<unknown> }[]) { const out = []; for (const s of sts) out.push(await s.run()); return out; } };
}
const env = (b: ReturnType<typeof banco>) => ({ DB: b, PRIMEIRO_ADMIN_EMAIL: "admin@exemplo.test",
  PRIMEIRO_ADMIN_SEGREDO: "segredo-de-teste-com-mais-de-32-caracteres", EMAILS_CADASTRO_EXCECAO: "teste@exemplo.test",
  TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres" });
const cadastroAdmin = (e: unknown) => pedir(e, "/api/auth/cadastro",
  { nome: "Admin", email: "admin@exemplo.test", senha: "senha-longa-1", segredoPrimeiroAdmin: "segredo-de-teste-com-mais-de-32-caracteres" });
async function pedir(e: unknown, caminho: string, corpo?: unknown, cookie?: string,
  cabecalhos: Record<string, string> = {}) {
  return worker.fetch(new Request(`https://sistema.test${caminho}`, {
    method: corpo ? "POST" : "GET",
    headers: { origin: "https://sistema.test", "content-type": "application/json", ...(cookie ? { cookie } : {}), ...cabecalhos },
    body: corpo ? JSON.stringify(corpo) : undefined,
  }), e as never);
}

function codigoTotp(manual: string, passosAdiante = 0): string {
  const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, valor = 0; const bytes: number[] = [];
  for (const letra of manual) { valor = (valor << 5) | alfabeto.indexOf(letra); bits += 5;
    if (bits >= 8) { bytes.push((valor >>> (bits - 8)) & 255); bits -= 8; } }
  const contador = Buffer.alloc(8);
  contador.writeUInt32BE(Math.floor(Date.now() / 30000) + passosAdiante, 4);
  const mac = createHmac("sha1", Buffer.from(bytes)).update(contador).digest();
  const inicio = mac[mac.length - 1] & 15;
  const numero = ((mac[inicio] & 127) << 24) | (mac[inicio + 1] << 16) | (mac[inicio + 2] << 8) | mac[inicio + 3];
  return String(numero % 1000000).padStart(6, "0");
}
async function completarTotp(e: unknown, r: Response, manualConhecido?: string, passosAdiante = 0) {
  const dados = await r.clone().json() as { estado: string; desafio?: string; segredoManual?: string; otpauth?: string };
  expect(["totp", "totp-cadastro"]).toContain(dados.estado);
  expect(r.headers.get("set-cookie")).toBeNull();
  const manual = dados.segredoManual ?? manualConhecido!;
  const final = await pedir(e, "/api/auth/totp", { desafio: dados.desafio, codigo: codigoTotp(manual, passosAdiante) });
  const corpo = await final.clone().json() as { codigosRecuperacao?: string[] };
  return { resposta: final, manual, codigos: corpo.codigosRecuperacao ?? [] };
}
const adminLogado = async (e: unknown) => completarTotp(e, await cadastroAdmin(e));
const cookieDe = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];

describe("autenticação própria", () => {
  it("recusa cadastro fora de @virtusolis e aceita exceção temporária aguardando aprovação, sem dados", async () => {
    const b = banco(); const e = env(b);
    const fora = await pedir(e, "/api/auth/cadastro", { nome: "X", email: "x@gmail.com", senha: "senha-longa-1" });
    expect(fora.status).toBe(201);
    expect((b.db.prepare("SELECT COUNT(*) AS n FROM pessoas WHERE email = 'x@gmail.com'").get() as { n: number }).n).toBe(0);
    const r = await pedir(e, "/api/auth/cadastro", { nome: "Teste", email: "teste@exemplo.test", senha: "senha-longa-1" });
    expect(r.status).toBe(201);
    expect((await r.clone().json() as { estado: string }).estado).toBe("aguardando-aprovacao");
    const login = await pedir(e, "/api/auth/login", { email: "teste@exemplo.test", senha: "senha-longa-1" });
    expect(login.status).toBe(403);
    expect((await pedir(e, "/api/dashboard")).status).toBe(401);
    const hash = (b.db.prepare("SELECT senha_hash FROM pessoas WHERE email = ?").get("teste@exemplo.test") as { senha_hash: string }).senha_hash;
    expect(Number(hash.split("$")[1])).toBeLessThanOrEqual(100000);
  });
  it("primeiro admin entra, aprova com papel procurement e procurement segue restrito", async () => {
    const e = env(banco());
    const admin = await adminLogado(e);
    expect(admin.resposta.status).toBe(200);
    const cookieAdmin = cookieDe(admin.resposta);
    await pedir(e, "/api/auth/cadastro", { nome: "Compras", email: "compras@virtusolis.com.br", senha: "senha-longa-2" });
    const lista = await (await pedir(e, "/api/pessoas", undefined, cookieAdmin)).json() as { pessoas: { id: string; email: string; aguardandoAprovacao: boolean }[] };
    const compras = lista.pessoas.find((p) => p.email.startsWith("compras@"))!;
    expect(compras.aguardandoAprovacao).toBe(true);
    const patch = await worker.fetch(new Request(`https://sistema.test/api/pessoas/${compras.id}`, {
      method: "PATCH", headers: { origin: "https://sistema.test", "content-type": "application/json", cookie: cookieAdmin },
      body: JSON.stringify({ ativo: true, papel: "procurement" }),
    }), e as never);
    expect(patch.status).toBe(200);
    const login = await completarTotp(e, await pedir(e, "/api/auth/login", { email: "compras@virtusolis.com.br", senha: "senha-longa-2" }));
    expect(login.resposta.status).toBe(200);
    const cookie = cookieDe(login.resposta);
    expect(cookie).toContain("virtusolis_sessao=");
    expect((await pedir(e, "/api/dashboard", undefined, cookie)).status).toBe(403);
    expect((await pedir(e, "/api/cotacoes", undefined, cookie)).status).toBe(200);
    expect((await pedir(e, "/api/auth/login", { email: "compras@virtusolis.com.br", senha: "errada-errada" })).status).toBe(401);
  });
  it("esqueci senha registra pedido e link do admin redefine uma vez", async () => {
    const e = env(banco());
    const admin = await adminLogado(e);
    const cookieAdmin = cookieDe(admin.resposta);
    expect((await pedir(e, "/api/auth/esqueci-senha", { email: "admin@exemplo.test" })).status).toBe(200);
    const lista = await (await pedir(e, "/api/pessoas", undefined, cookieAdmin)).json() as { pessoas: { id: string; resetSolicitado: boolean }[] };
    expect(lista.pessoas[0].resetSolicitado).toBe(true);
    const link = await (await pedir(e, `/api/pessoas/${lista.pessoas[0].id}/redefinir-senha`, {}, cookieAdmin)).json() as { caminho: string };
    const token = new URLSearchParams(link.caminho.split("?")[1]).get("redefinir")!;
    expect((await pedir(e, "/api/auth/redefinir-senha", { token, senha: "nova-senha-123" })).status).toBe(200);
    expect((await pedir(e, "/api/auth/redefinir-senha", { token, senha: "outra-senha-123" })).status).toBe(400);
    const relogin = await completarTotp(e, await pedir(e, "/api/auth/login", { email: "admin@exemplo.test", senha: "nova-senha-123" }), admin.manual, 1);
    expect(relogin.resposta.status).toBe(200);
  });
});

describe("segurança do cadastro e limites", () => {
  it("cadastro não define senha de pessoa existente; primeira senha só pelo link do admin", async () => {
    const b = banco(); const e = env(b);
    const cookieAdmin = cookieDe((await adminLogado(e)).resposta);
    const agora = new Date().toISOString();
    b.db.prepare("INSERT INTO pessoas (id,email,nome,papel,ativo,criado_em,atualizado_em) VALUES (?,?,?,?,1,?,?)")
      .run("p1", "compras@virtusolis.com.br", "Compras", "procurement", agora, agora);
    const tentativa = await pedir(e, "/api/auth/cadastro",
      { nome: "Invasor", email: "compras@virtusolis.com.br", senha: "senha-do-invasor" });
    expect(tentativa.status).toBe(201);
    expect(tentativa.headers.get("set-cookie")).toBeNull();
    const pessoa = b.db.prepare("SELECT nome, senha_hash FROM pessoas WHERE id='p1'").get() as { nome: string; senha_hash: string | null };
    expect(pessoa).toEqual({ nome: "Compras", senha_hash: null });
    expect((await pedir(e, "/api/auth/login", { email: "compras@virtusolis.com.br", senha: "senha-do-invasor" })).status).toBe(401);
    const link = await (await pedir(e, "/api/pessoas/p1/redefinir-senha", {}, cookieAdmin)).json() as { caminho: string };
    const token = new URLSearchParams(link.caminho.split("?")[1]).get("redefinir")!;
    expect((await pedir(e, "/api/auth/redefinir-senha", { token, senha: "primeira-senha-1" })).status).toBe(200);
    const entrada = await completarTotp(e, await pedir(e, "/api/auth/login", { email: "compras@virtusolis.com.br", senha: "primeira-senha-1" }));
    expect(entrada.resposta.status).toBe(200);
  });
  it("primeiro administrador só define senha com o segredo de configuração", async () => {
    const e = env(banco());
    expect((await pedir(e, "/api/auth/cadastro",
      { nome: "Admin", email: "admin@exemplo.test", senha: "senha-longa-1" })).status).toBe(201);
    expect((await pedir(e, "/api/auth/cadastro",
      { nome: "Admin", email: "admin@exemplo.test", senha: "senha-longa-1", segredoPrimeiroAdmin: "errado" })).status).toBe(201);
    expect((await pedir(e, "/api/auth/login",
      { email: "admin@exemplo.test", senha: "senha-longa-1" })).status).toBe(401);
    expect((await cadastroAdmin(e)).status).toBe(201);
  });
  it("limita tentativas de login, cadastro e esqueci-senha", async () => {
    const e = env(banco());
    for (let i = 0; i < 10; i++)
      expect((await pedir(e, "/api/auth/login", { email: "a@virtusolis.com.br", senha: "errada-errada" })).status).toBe(401);
    expect((await pedir(e, "/api/auth/login", { email: "a@virtusolis.com.br", senha: "errada-errada" })).status).toBe(429);
    for (let i = 0; i < 5; i++)
      expect((await pedir(e, "/api/auth/cadastro", { nome: "X", email: "x@fora.test", senha: "senha-longa-1" })).status).toBe(201);
    expect((await pedir(e, "/api/auth/cadastro", { nome: "X", email: "x@fora.test", senha: "senha-longa-1" })).status).toBe(429);
    for (let i = 0; i < 5; i++)
      expect((await pedir(e, "/api/auth/esqueci-senha", { email: "a@virtusolis.com.br" })).status).toBe(200);
    expect((await pedir(e, "/api/auth/esqueci-senha", { email: "a@virtusolis.com.br" })).status).toBe(429);
  });
});

describe("verificação em duas etapas", () => {
  it("sessão só depois do código, segredo cifrado e recuperação de uso único", async () => {
    const b = banco(); const e = env(b);
    const inicio = await cadastroAdmin(e);
    expect(inicio.status).toBe(201);
    expect(inicio.headers.get("set-cookie")).toBeNull();
    const dados = await inicio.clone().json() as { estado: string; otpauth: string; segredoManual: string };
    expect(dados.estado).toBe("totp-cadastro");
    expect(dados.otpauth).toContain("otpauth://totp/");
    const admin = await completarTotp(e, inicio);
    expect(admin.resposta.status).toBe(200);
    expect(admin.codigos).toHaveLength(8);
    const guardado = (b.db.prepare("SELECT totp_segredo_cifrado, totp_ativado_em FROM pessoas WHERE email = 'admin@exemplo.test'")
      .get() as { totp_segredo_cifrado: string; totp_ativado_em: string });
    expect(guardado.totp_segredo_cifrado).toMatch(/^v2\./);
    expect(guardado.totp_segredo_cifrado).not.toContain(admin.manual);
    expect(guardado.totp_ativado_em).toBeTruthy();
    const hashes = b.db.prepare("SELECT codigo_hash FROM codigos_recuperacao").all() as { codigo_hash: string }[];
    expect(hashes).toHaveLength(8);
    for (const codigo of admin.codigos)
      expect(hashes.map((h) => h.codigo_hash)).not.toContain(codigo.replace("-", ""));
    // Login com senha não cria sessão; código de recuperação entra uma vez.
    const desafio1 = await pedir(e, "/api/auth/login", { email: "admin@exemplo.test", senha: "senha-longa-1" });
    expect(desafio1.headers.get("set-cookie")).toBeNull();
    const d1 = await desafio1.json() as { estado: string; desafio: string };
    expect(d1.estado).toBe("totp");
    const comRecuperacao = await pedir(e, "/api/auth/totp", { desafio: d1.desafio, codigo: admin.codigos[0] });
    expect(comRecuperacao.status).toBe(200);
    expect(cookieDe(comRecuperacao)).toContain("virtusolis_sessao=");
    const desafio2 = await pedir(e, "/api/auth/login", { email: "admin@exemplo.test", senha: "senha-longa-1" });
    const d2 = await desafio2.json() as { desafio: string };
    expect((await pedir(e, "/api/auth/totp", { desafio: d2.desafio, codigo: admin.codigos[0] })).status).toBe(401);
    const comCodigo = await pedir(e, "/api/auth/totp", { desafio: d2.desafio, codigo: codigoTotp(admin.manual, 1) });
    expect(comCodigo.status).toBe(200);
  });
  it("limita tentativas de código e administrador zera encerrando sessões", async () => {
    const b = banco(); const e = env(b);
    const admin = await adminLogado(e);
    const cookieAdmin = cookieDe(admin.resposta);
    await pedir(e, "/api/auth/cadastro", { nome: "Compras", email: "compras@virtusolis.com.br", senha: "senha-longa-2" });
    const lista = await (await pedir(e, "/api/pessoas", undefined, cookieAdmin)).json() as
      { pessoas: { id: string; email: string; totpAtivo: boolean }[] };
    const compras = lista.pessoas.find((p) => p.email.startsWith("compras@"))!;
    await worker.fetch(new Request(`https://sistema.test/api/pessoas/${compras.id}`, {
      method: "PATCH", headers: { origin: "https://sistema.test", "content-type": "application/json", cookie: cookieAdmin },
      body: JSON.stringify({ ativo: true, papel: "procurement" }),
    }), e as never);
    const entrada = await completarTotp(e,
      await pedir(e, "/api/auth/login", { email: "compras@virtusolis.com.br", senha: "senha-longa-2" }));
    const cookieCompras = cookieDe(entrada.resposta);
    expect((await pedir(e, "/api/cotacoes", undefined, cookieCompras)).status).toBe(200);
    // Código errado repetido bate no limite.
    const desafio = await (await pedir(e, "/api/auth/login",
      { email: "compras@virtusolis.com.br", senha: "senha-longa-2" })).json() as { desafio: string };
    for (let i = 0; i < 5; i++)
      expect((await pedir(e, "/api/auth/totp", { desafio: desafio.desafio, codigo: "000000" })).status).toBe(401);
    expect((await pedir(e, "/api/auth/totp", { desafio: desafio.desafio, codigo: codigoTotp(entrada.manual) })).status).toBe(429);
    // Zerar pelo admin encerra a sessão e exige novo cadastro por QR.
    const zerar = await pedir(e, `/api/pessoas/${compras.id}/zerar-totp`, {}, cookieAdmin);
    expect(zerar.status).toBe(200);
    expect((await pedir(e, "/api/cotacoes", undefined, cookieCompras)).status).toBe(401);
    const linha = b.db.prepare("SELECT totp_segredo_cifrado, totp_ativado_em FROM pessoas WHERE id = ?")
      .get(compras.id) as { totp_segredo_cifrado: string | null; totp_ativado_em: string | null };
    expect(linha).toEqual({ totp_segredo_cifrado: null, totp_ativado_em: null });
    const novoInicio = await pedir(e, "/api/auth/login", { email: "compras@virtusolis.com.br", senha: "senha-longa-2" });
    expect((await novoInicio.clone().json() as { estado: string }).estado).toBe("totp-cadastro");
    // Quem não gerencia pessoas não zera.
    const reentrada = await completarTotp(e, novoInicio);
    expect((await pedir(e, `/api/pessoas/${compras.id}/zerar-totp`, {}, cookieDe(reentrada.resposta))).status).toBe(403);
  });
});

describe("correções do TOTP", () => {
  const loginAdmin = (e: unknown) =>
    pedir(e, "/api/auth/login", { email: "admin@exemplo.test", senha: "senha-longa-1" });
  const desafioDe = async (r: Response) => (await r.json() as { desafio: string }).desafio;

  it("sessão de quem não tem TOTP ativado não acessa nada", async () => {
    const b = banco(); const e = env(b);
    const admin = await adminLogado(e);
    const cookie = cookieDe(admin.resposta);
    expect((await pedir(e, "/api/pessoas", undefined, cookie)).status).toBe(200);
    b.db.prepare("UPDATE pessoas SET totp_ativado_em = NULL").run();
    expect((await pedir(e, "/api/pessoas", undefined, cookie)).status).toBe(401);
  });

  it("código TOTP aceito não entra de novo (replay)", async () => {
    const e = env(banco());
    const admin = await adminLogado(e);
    const codigo = codigoTotp(admin.manual, 1);
    const d1 = await desafioDe(await loginAdmin(e));
    expect((await pedir(e, "/api/auth/totp", { desafio: d1, codigo })).status).toBe(200);
    const d2 = await desafioDe(await loginAdmin(e));
    expect((await pedir(e, "/api/auth/totp", { desafio: d2, codigo })).status).toBe(401);
  });

  it("limite de palpites é por conta, mesmo trocando desafio e endereço", async () => {
    const e = env(banco());
    const admin = await adminLogado(e);
    for (let i = 0; i < 5; i++) {
      const d = await desafioDe(await loginAdmin(e));
      const r = await pedir(e, "/api/auth/totp", { desafio: d, codigo: "000000" },
        undefined, { "cf-connecting-ip": `203.0.113.${i}` });
      expect(r.status).toBe(401);
    }
    const d = await desafioDe(await loginAdmin(e));
    const r = await pedir(e, "/api/auth/totp",
      { desafio: d, codigo: codigoTotp(admin.manual, 1) },
      undefined, { "cf-connecting-ip": "203.0.113.99" });
    expect(r.status).toBe(429);
  });

  it("palpites em paralelo não furam o limite nem criam duas sessões", async () => {
    const b = banco(); const e = env(b);
    const admin = await adminLogado(e);
    const d = await desafioDe(await loginAdmin(e));
    const palpites = await Promise.all(Array.from({ length: 10 }, () =>
      pedir(e, "/api/auth/totp", { desafio: d, codigo: "000000" })));
    expect(palpites.filter((r) => r.status === 401)).toHaveLength(5);
    expect(palpites.filter((r) => r.status === 429)).toHaveLength(5);
    // Desafio válido usado em paralelo: uma sessão só.
    b.db.prepare("DELETE FROM tentativas_auth").run();
    const d2 = await desafioDe(await loginAdmin(e));
    const codigo = codigoTotp(admin.manual, 1);
    const usos = await Promise.all([
      pedir(e, "/api/auth/totp", { desafio: d2, codigo }),
      pedir(e, "/api/auth/totp", { desafio: d2, codigo }),
    ]);
    expect(usos.map((r) => r.status).sort()).toEqual([200, 401]);
    const sessoes = b.db.prepare("SELECT COUNT(*) AS n FROM sessoes").get() as { n: number };
    expect(sessoes.n).toBe(2); // cadastro + um uso do desafio
  });

  it("código de recuperação em paralelo vale uma vez; formato antigo ainda entra", async () => {
    const b = banco(); const e = env(b);
    const admin = await adminLogado(e);
    expect(admin.codigos[0]).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
    const guardados = b.db.prepare("SELECT codigo_hash FROM codigos_recuperacao").all() as { codigo_hash: string }[];
    expect(guardados.every((g) => g.codigo_hash.startsWith("v2."))).toBe(true);
    const pessoa = b.db.prepare("SELECT id FROM pessoas").get() as { id: string };
    const agora = new Date().toISOString();
    const expira = new Date(Date.now() + 600_000).toISOString();
    const hashDesafio = createHash("sha256").update("desafio-paralelo").digest("base64url");
    b.db.prepare(`INSERT INTO desafios_totp (token_hash, pessoa_id, tipo, expira_em, criado_em)
      VALUES (?, ?, 'login', ?, ?)`).run(hashDesafio, pessoa.id, expira, agora);
    const d1 = await desafioDe(await loginAdmin(e));
    const usos = await Promise.all([
      pedir(e, "/api/auth/totp", { desafio: d1, codigo: admin.codigos[0] }),
      pedir(e, "/api/auth/totp", { desafio: "desafio-paralelo", codigo: admin.codigos[0] }),
    ]);
    expect(usos.map((r) => r.status).sort()).toEqual([200, 401]);
    // Código antigo de 8 letras, guardado como hash sem sal, segue válido uma vez.
    const antigo = createHash("sha256").update("ABCD2345").digest("base64url");
    b.db.prepare(`INSERT INTO codigos_recuperacao (codigo_hash, pessoa_id, criado_em)
      VALUES (?, ?, ?)`).run(antigo, pessoa.id, agora);
    const d2 = await desafioDe(await loginAdmin(e));
    expect((await pedir(e, "/api/auth/totp", { desafio: d2, codigo: "ABCD-2345" })).status).toBe(200);
    const d3 = await desafioDe(await loginAdmin(e));
    expect((await pedir(e, "/api/auth/totp", { desafio: d3, codigo: "ABCD-2345" })).status).toBe(401);
  });

  it("zerar o TOTP invalida desafio já emitido e não é desfeito por ele", async () => {
    const b = banco(); const e = env(b);
    const admin = await adminLogado(e);
    const cookieAdmin = cookieDe(admin.resposta);
    const pessoa = b.db.prepare("SELECT id FROM pessoas").get() as { id: string };
    const d = await desafioDe(await loginAdmin(e));
    expect((await pedir(e, `/api/pessoas/${pessoa.id}/zerar-totp`, {}, cookieAdmin)).status).toBe(200);
    const r = await pedir(e, "/api/auth/totp", { desafio: d, codigo: codigoTotp(admin.manual, 1) });
    expect(r.status).toBe(401);
    expect(r.headers.get("set-cookie")).toBeNull();
    const linha = b.db.prepare("SELECT totp_ativado_em FROM pessoas").get() as { totp_ativado_em: string | null };
    expect(linha.totp_ativado_em).toBeNull();
  });

  it("chave de cifragem ausente ou curta fecha o acesso; segredo adulterado não entra", async () => {
    const b = banco(); const e = env(b);
    const admin = await adminLogado(e);
    for (const ambiente of [
      { ...e, TOTP_CHAVE_CIFRAGEM: undefined },
      { ...e, TOTP_CHAVE_CIFRAGEM: "curta" },
    ]) {
      const eu = await pedir(ambiente, "/api/eu");
      expect((await eu.json() as { estado: string }).estado).toBe("configuracao-faltando");
      expect((await loginAdmin(ambiente)).status).toBe(503);
    }
    const guardado = (b.db.prepare("SELECT totp_segredo_cifrado FROM pessoas").get() as
      { totp_segredo_cifrado: string }).totp_segredo_cifrado;
    const adulterado = guardado.slice(0, -2) + (guardado.endsWith("A") ? "B" : "A") + guardado.slice(-1);
    b.db.prepare("UPDATE pessoas SET totp_segredo_cifrado = ?").run(adulterado);
    const d = await desafioDe(await loginAdmin(e));
    expect((await pedir(e, "/api/auth/totp",
      { desafio: d, codigo: codigoTotp(admin.manual, 1) })).status).toBe(401);
  });

  it("segredo no formato antigo entra e é recifrado no formato novo", async () => {
    const b = banco(); const e = env(b);
    await adminLogado(e);
    const segredo = randomBytes(20);
    const chaveAntiga = createHash("sha256")
      .update("chave-de-teste-totp-com-mais-de-32-caracteres").digest();
    const iv = randomBytes(12);
    const cifra = createCipheriv("aes-256-gcm", chaveAntiga, iv);
    const cifrado = Buffer.concat([cifra.update(segredo), cifra.final(), cifra.getAuthTag()]);
    b.db.prepare("UPDATE pessoas SET totp_segredo_cifrado = ?, totp_ultimo_passo = NULL")
      .run(`v1.${iv.toString("base64url")}.${cifrado.toString("base64url")}`);
    const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0, valor = 0, manual = "";
    for (const byte of segredo) {
      valor = (valor << 8) | byte; bits += 8;
      while (bits >= 5) { manual += alfabeto[(valor >>> (bits - 5)) & 31]; bits -= 5; }
    }
    const d = await desafioDe(await loginAdmin(e));
    expect((await pedir(e, "/api/auth/totp", { desafio: d, codigo: codigoTotp(manual) })).status).toBe(200);
    const depois = (b.db.prepare("SELECT totp_segredo_cifrado FROM pessoas").get() as
      { totp_segredo_cifrado: string }).totp_segredo_cifrado;
    expect(depois).toMatch(/^v2\./);
  });
});

describe("correções do cadastro, links e limites", () => {
  it("cadastro responde igual para existente, novo, fora da casa e primeiro admin sem segredo", async () => {
    const e = env(banco());
    await adminLogado(e);
    const respostas = [];
    for (const corpo of [
      { nome: "Admin", email: "admin@exemplo.test", senha: "senha-longa-9" },
      { nome: "Nova", email: "nova@virtusolis.com.br", senha: "senha-longa-9" },
      { nome: "Fora", email: "fora@gmail.com", senha: "senha-longa-9" },
      { nome: "Exceção", email: "teste@exemplo.test", senha: "senha-longa-9" },
    ]) {
      const r = await pedir(e, "/api/auth/cadastro", corpo);
      respostas.push({ status: r.status, corpo: await r.json() });
    }
    for (const r of respostas) expect(r).toEqual(respostas[0]);
    // Senha do admin não mudou pelo cadastro uniforme.
    expect((await pedir(e, "/api/auth/login",
      { email: "admin@exemplo.test", senha: "senha-longa-9" })).status).toBe(401);
  });

  it("primeiro admin já cadastrado sem senha entra com o segredo; segredo curto não vale", async () => {
    const b = banco(); const e = env(b);
    const agora = new Date().toISOString();
    b.db.prepare(`INSERT INTO pessoas (id,email,nome,papel,ativo,criado_em,atualizado_em)
      VALUES ('a1','admin@exemplo.test','Admin','administrador',1,?,?)`).run(agora, agora);
    const curto = { ...e, PRIMEIRO_ADMIN_SEGREDO: "curto" };
    const tentativa = await pedir(curto, "/api/auth/cadastro",
      { nome: "Admin", email: "admin@exemplo.test", senha: "senha-longa-1", segredoPrimeiroAdmin: "curto" });
    expect((await tentativa.json() as { estado: string }).estado).toBe("aguardando-aprovacao");
    const entrada = await completarTotp(e, await cadastroAdmin(e));
    expect(entrada.resposta.status).toBe(200);
  });

  it("link novo revoga o anterior, usar revoga os demais e uso em paralelo vale uma vez", async () => {
    const b = banco(); const e = env(b);
    const admin = await adminLogado(e);
    const cookieAdmin = cookieDe(admin.resposta);
    const pessoa = b.db.prepare("SELECT id FROM pessoas").get() as { id: string };
    const gerar = async () => {
      const link = await (await pedir(e, `/api/pessoas/${pessoa.id}/redefinir-senha`, {}, cookieAdmin))
        .json() as { caminho: string };
      return new URLSearchParams(link.caminho.split("?")[1]).get("redefinir")!;
    };
    const primeiro = await gerar();
    const segundo = await gerar();
    expect((await pedir(e, "/api/auth/redefinir-senha",
      { token: primeiro, senha: "nova-senha-123" })).status).toBe(400);
    const usos = await Promise.all([
      pedir(e, "/api/auth/redefinir-senha", { token: segundo, senha: "nova-senha-123" }),
      pedir(e, "/api/auth/redefinir-senha", { token: segundo, senha: "outra-senha-123" }),
    ]);
    expect(usos.map((r) => r.status).sort()).toEqual([200, 400]);
    // Link expirado não vale.
    const expirado = createHash("sha256").update("link-expirado").digest("base64url");
    b.db.prepare(`INSERT INTO tokens_redefinicao (token_hash, pessoa_id, expira_em, criado_em)
      VALUES (?, ?, ?, ?)`).run(expirado, pessoa.id,
      new Date(Date.now() - 1000).toISOString(), new Date().toISOString());
    expect((await pedir(e, "/api/auth/redefinir-senha",
      { token: "link-expirado", senha: "nova-senha-456" })).status).toBe(400);
  });

  it("limite por e-mail segura rotação de endereço e x-forwarded-for forjado", async () => {
    const e = env(banco());
    for (let i = 0; i < 10; i++) {
      const r = await pedir(e, "/api/auth/login",
        { email: "alvo@virtusolis.com.br", senha: "errada-errada" }, undefined,
        { "cf-connecting-ip": `203.0.113.${i}`, "x-forwarded-for": `198.51.100.${i}` });
      expect(r.status).toBe(401);
    }
    const r = await pedir(e, "/api/auth/login",
      { email: "alvo@virtusolis.com.br", senha: "errada-errada" }, undefined,
      { "cf-connecting-ip": "203.0.113.200" });
    expect(r.status).toBe(429);
    // Login de e-mail inexistente responde igual ao de senha errada.
    const inexistente = await pedir(e, "/api/auth/login",
      { email: "ninguem@virtusolis.com.br", senha: "errada-errada" });
    expect(inexistente.status).toBe(401);
    expect(await inexistente.json()).toEqual({ erro: "E-mail ou senha incorretos." });
  });
});
