import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import worker from "../worker/index";

function banco() {
  const db = new DatabaseSync(":memory:");
  for (const m of ["0001_pessoas","0002_rfqs_pipeline","0003_workspace","0004_backup","0005_radar","0006_vinculos_autor","0011_cotacoes","0012_cotacoes_mutacao", "0013_auth_propria","0014_auth_tabelas","0015_tentativas_auth","0016_totp"])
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
  PRIMEIRO_ADMIN_SEGREDO: "segredo-de-teste", EMAILS_CADASTRO_EXCECAO: "teste@exemplo.test",
  TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp" });
const cadastroAdmin = (e: unknown) => pedir(e, "/api/auth/cadastro",
  { nome: "Admin", email: "admin@exemplo.test", senha: "senha-longa-1", segredoPrimeiroAdmin: "segredo-de-teste" });
async function pedir(e: unknown, caminho: string, corpo?: unknown, cookie?: string) {
  return worker.fetch(new Request(`https://sistema.test${caminho}`, {
    method: corpo ? "POST" : "GET",
    headers: { origin: "https://sistema.test", "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  }), e as never);
}

function codigoTotp(manual: string): string {
  const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, valor = 0; const bytes: number[] = [];
  for (const letra of manual) { valor = (valor << 5) | alfabeto.indexOf(letra); bits += 5;
    if (bits >= 8) { bytes.push((valor >>> (bits - 8)) & 255); bits -= 8; } }
  const contador = Buffer.alloc(8);
  contador.writeUInt32BE(Math.floor(Date.now() / 30000), 4);
  const mac = createHmac("sha1", Buffer.from(bytes)).update(contador).digest();
  const inicio = mac[mac.length - 1] & 15;
  const numero = ((mac[inicio] & 127) << 24) | (mac[inicio + 1] << 16) | (mac[inicio + 2] << 8) | mac[inicio + 3];
  return String(numero % 1000000).padStart(6, "0");
}
async function completarTotp(e: unknown, r: Response, manualConhecido?: string) {
  const dados = await r.clone().json() as { estado: string; desafio?: string; segredoManual?: string; otpauth?: string };
  expect(["totp", "totp-cadastro"]).toContain(dados.estado);
  expect(r.headers.get("set-cookie")).toBeNull();
  const manual = dados.segredoManual ?? manualConhecido!;
  const final = await pedir(e, "/api/auth/totp", { desafio: dados.desafio, codigo: codigoTotp(manual) });
  const corpo = await final.clone().json() as { codigosRecuperacao?: string[] };
  return { resposta: final, manual, codigos: corpo.codigosRecuperacao ?? [] };
}
const adminLogado = async (e: unknown) => completarTotp(e, await cadastroAdmin(e));
const cookieDe = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];

describe("autenticação própria", () => {
  it("recusa cadastro fora de @virtusolis e aceita exceção temporária aguardando aprovação, sem dados", async () => {
    const b = banco(); const e = env(b);
    expect((await pedir(e, "/api/auth/cadastro", { nome: "X", email: "x@gmail.com", senha: "senha-longa-1" })).status).toBe(403);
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
    const relogin = await completarTotp(e, await pedir(e, "/api/auth/login", { email: "admin@exemplo.test", senha: "nova-senha-123" }), admin.manual);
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
    expect(tentativa.status).toBe(409);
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
      { nome: "Admin", email: "admin@exemplo.test", senha: "senha-longa-1" })).status).toBe(403);
    expect((await pedir(e, "/api/auth/cadastro",
      { nome: "Admin", email: "admin@exemplo.test", senha: "senha-longa-1", segredoPrimeiroAdmin: "errado" })).status).toBe(403);
    expect((await cadastroAdmin(e)).status).toBe(201);
  });
  it("limita tentativas de login, cadastro e esqueci-senha", async () => {
    const e = env(banco());
    for (let i = 0; i < 10; i++)
      expect((await pedir(e, "/api/auth/login", { email: "a@virtusolis.com.br", senha: "errada-errada" })).status).toBe(401);
    expect((await pedir(e, "/api/auth/login", { email: "a@virtusolis.com.br", senha: "errada-errada" })).status).toBe(429);
    for (let i = 0; i < 5; i++)
      expect((await pedir(e, "/api/auth/cadastro", { nome: "X", email: "x@fora.test", senha: "senha-longa-1" })).status).toBe(403);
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
    expect(guardado.totp_segredo_cifrado).toMatch(/^v1\./);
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
    const comCodigo = await pedir(e, "/api/auth/totp", { desafio: d2.desafio, codigo: codigoTotp(admin.manual) });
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
