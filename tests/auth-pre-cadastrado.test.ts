import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import worker from "../worker/index";

function banco() {
  const db = new DatabaseSync(":memory:");
  for (const m of ["0001_pessoas","0002_rfqs_pipeline","0003_workspace","0004_backup","0005_radar","0006_vinculos_autor","0011_cotacoes","0012_cotacoes_mutacao","0013_auth_propria","0014_auth_tabelas"])
    db.exec(readFileSync(`migrations/${m}.sql`, "utf8"));
  const agora = new Date().toISOString();
  db.prepare("INSERT INTO pessoas (id,email,nome,papel,ativo,criado_em,atualizado_em) VALUES (?,?,?,?,1,?,?)")
    .run("p1", "mmofr031088@gmail.com", "Teste", "procurement", agora, agora);
  return { prepare(sql: string) { const c = db.prepare(sql); let v: unknown[] = [];
    const st = { bind(...n: unknown[]) { v = n; return st; },
      async first<T>() { return (c.get(...(v as never[])) as T) ?? null; },
      async all<T>() { return { results: c.all(...(v as never[])) as T[] }; },
      async run() { const r = c.run(...(v as never[])); return { meta: { changes: Number(r.changes) } }; } };
    return st; },
    async batch(sts: { run(): Promise<unknown> }[]) { const out = []; for (const s of sts) out.push(await s.run()); return out; } };
}

describe("cadastro de pessoa pre-cadastrada", () => {
  it("procurement ativo define a propria senha, entra e segue restrito", async () => {
    const e = { DB: banco(), PRIMEIRO_ADMIN_EMAIL: "m.freitasr03@gmail.com" };
    const pedir = (caminho: string, corpo?: unknown, cookie?: string) =>
      worker.fetch(new Request(`https://sistema.test${caminho}`, {
        method: corpo ? "POST" : "GET",
        headers: { origin: "https://sistema.test", "content-type": "application/json", ...(cookie ? { cookie } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined,
      }), e as never);
    const r = await pedir("/api/auth/cadastro", { nome: "Teste Procurement", email: "mmofr031088@gmail.com", senha: "senha-longa-1" });
    expect(r.status).toBe(200);
    const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
    expect(cookie).toContain("virtusolis_sessao=");
    expect((await pedir("/api/cotacoes", undefined, cookie)).status).toBe(200);
    expect((await pedir("/api/dashboard", undefined, cookie)).status).toBe(403);
    expect((await pedir("/api/auth/login", { email: "mmofr031088@gmail.com", senha: "senha-longa-1" })).status).toBe(200);
  });
});
