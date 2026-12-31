import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import worker from "../worker/index";

function banco() {
  const db = new DatabaseSync(":memory:");
  for (const m of ["0001_pessoas","0002_rfqs_pipeline","0003_workspace","0004_backup","0005_radar","0006_vinculos_autor","0011_cotacoes","0012_cotacoes_mutacao", "0013_auth_propria"])
    db.exec(readFileSync(`migrations/${m}.sql`, "utf8"));
  return { db, prepare(sql: string) { const c = db.prepare(sql); let v: unknown[] = [];
    const st = { bind(...n: unknown[]) { v = n; return st; },
      async first<T>() { return (c.get(...(v as never[])) as T) ?? null; },
      async all<T>() { return { results: c.all(...(v as never[])) as T[] }; },
      async run() { const r = c.run(...(v as never[])); return { meta: { changes: Number(r.changes) } }; } };
    return st; },
    async batch(sts: { run(): Promise<unknown> }[]) { const out = []; for (const s of sts) out.push(await s.run()); return out; } };
}
const env = (b: ReturnType<typeof banco>) => ({ DB: b, PRIMEIRO_ADMIN_EMAIL: "m.freitasr03@gmail.com" });
async function pedir(e: unknown, caminho: string, corpo?: unknown, cookie?: string) {
  return worker.fetch(new Request(`https://sistema.test${caminho}`, {
    method: corpo ? "POST" : "GET",
    headers: { origin: "https://sistema.test", "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  }), e as never);
}
const cookieDe = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];

describe("autenticação própria", () => {
  it("recusa cadastro fora de @virtusolis e aceita exceção temporária aguardando aprovação, sem dados", async () => {
    const b = banco(); const e = env(b);
    expect((await pedir(e, "/api/auth/cadastro", { nome: "X", email: "x@gmail.com", senha: "senha-longa-1" })).status).toBe(403);
    const r = await pedir(e, "/api/auth/cadastro", { nome: "Teste", email: "mmofr031088@gmail.com", senha: "senha-longa-1" });
    expect(r.status).toBe(201);
    expect((await r.clone().json() as { estado: string }).estado).toBe("aguardando-aprovacao");
    const login = await pedir(e, "/api/auth/login", { email: "mmofr031088@gmail.com", senha: "senha-longa-1" });
    expect(login.status).toBe(403);
    expect((await pedir(e, "/api/dashboard")).status).toBe(401);
    const hash = (b.db.prepare("SELECT senha_hash FROM pessoas WHERE email = ?").get("mmofr031088@gmail.com") as { senha_hash: string }).senha_hash;
    expect(Number(hash.split("$")[1])).toBeLessThanOrEqual(100000);
  });
  it("primeiro admin entra, aprova com papel procurement e procurement segue restrito", async () => {
    const e = env(banco());
    const admin = await pedir(e, "/api/auth/cadastro", { nome: "Admin", email: "m.freitasr03@gmail.com", senha: "senha-longa-1" });
    expect(admin.status).toBe(201);
    const cookieAdmin = cookieDe(admin);
    await pedir(e, "/api/auth/cadastro", { nome: "Compras", email: "compras@virtusolis.com.br", senha: "senha-longa-2" });
    const lista = await (await pedir(e, "/api/pessoas", undefined, cookieAdmin)).json() as { pessoas: { id: string; email: string; aguardandoAprovacao: boolean }[] };
    const compras = lista.pessoas.find((p) => p.email.startsWith("compras@"))!;
    expect(compras.aguardandoAprovacao).toBe(true);
    const patch = await worker.fetch(new Request(`https://sistema.test/api/pessoas/${compras.id}`, {
      method: "PATCH", headers: { origin: "https://sistema.test", "content-type": "application/json", cookie: cookieAdmin },
      body: JSON.stringify({ ativo: true, papel: "procurement" }),
    }), e as never);
    expect(patch.status).toBe(200);
    const login = await pedir(e, "/api/auth/login", { email: "compras@virtusolis.com.br", senha: "senha-longa-2" });
    expect(login.status).toBe(200);
    const cookie = cookieDe(login);
    expect(cookie).toContain("virtusolis_sessao=");
    expect((await pedir(e, "/api/dashboard", undefined, cookie)).status).toBe(403);
    expect((await pedir(e, "/api/cotacoes", undefined, cookie)).status).toBe(200);
    expect((await pedir(e, "/api/auth/login", { email: "compras@virtusolis.com.br", senha: "errada-errada" })).status).toBe(401);
  });
  it("esqueci senha registra pedido e link do admin redefine uma vez", async () => {
    const e = env(banco());
    const admin = await pedir(e, "/api/auth/cadastro", { nome: "Admin", email: "m.freitasr03@gmail.com", senha: "senha-longa-1" });
    const cookieAdmin = cookieDe(admin);
    expect((await pedir(e, "/api/auth/esqueci-senha", { email: "m.freitasr03@gmail.com" })).status).toBe(200);
    const lista = await (await pedir(e, "/api/pessoas", undefined, cookieAdmin)).json() as { pessoas: { id: string; resetSolicitado: boolean }[] };
    expect(lista.pessoas[0].resetSolicitado).toBe(true);
    const link = await (await pedir(e, `/api/pessoas/${lista.pessoas[0].id}/redefinir-senha`, {}, cookieAdmin)).json() as { caminho: string };
    const token = new URLSearchParams(link.caminho.split("?")[1]).get("redefinir")!;
    expect((await pedir(e, "/api/auth/redefinir-senha", { token, senha: "nova-senha-123" })).status).toBe(200);
    expect((await pedir(e, "/api/auth/redefinir-senha", { token, senha: "outra-senha-123" })).status).toBe(400);
    expect((await pedir(e, "/api/auth/login", { email: "m.freitasr03@gmail.com", senha: "nova-senha-123" })).status).toBe(200);
  });
});
