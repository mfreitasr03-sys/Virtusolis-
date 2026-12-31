import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/**
 * Sessão de teste equivalente à criada depois do TOTP: semeia a sessão
 * direto no banco local. Login do Access não contorna a verificação em
 * duas etapas, então os testes de comportamento entram por sessão.
 */
export function cookieSessaoTeste(banco: DatabaseSync, email: string, adminEmail: string): string {
  const agora = new Date().toISOString();
  let pessoa = banco.prepare("SELECT id FROM pessoas WHERE email = ? COLLATE NOCASE")
    .get(email) as { id: string } | undefined;
  if (!pessoa && email === adminEmail) {
    const admin = banco.prepare(
      "SELECT id FROM pessoas WHERE papel = 'administrador' AND ativo = 1").get();
    if (!admin) {
      const id = randomUUID();
      banco.prepare(
        `INSERT INTO pessoas (id, email, nome, papel, ativo, criado_em, atualizado_em)
         VALUES (?, ?, ?, 'administrador', 1, ?, ?)`,
      ).run(id, email, email.split("@")[0], agora, agora);
      pessoa = { id };
    }
  }
  if (!pessoa) return "";
  banco.prepare("UPDATE pessoas SET totp_ativado_em = COALESCE(totp_ativado_em, ?) WHERE id = ?")
    .run(agora, pessoa.id);
  const token = `sessao-teste-${email}`;
  const hash = createHash("sha256").update(token).digest("base64url");
  banco.prepare(
    `INSERT INTO sessoes (token_hash, pessoa_id, expira_em, criado_em) VALUES (?, ?, ?, ?)
     ON CONFLICT(token_hash) DO UPDATE SET pessoa_id = excluded.pessoa_id, expira_em = excluded.expira_em`,
  ).run(hash, pessoa.id, new Date(Date.now() + 3600_000).toISOString(), agora);
  return `virtusolis_sessao=${token}`;
}

export function emailDoTokenTeste(token: string): string {
  try {
    const dados = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) as { email?: string };
    return dados.email ?? "";
  } catch {
    return "";
  }
}
