/**
 * Servidor do teste de navegador: gera um par de chaves na hora, publica a
 * chave pública localmente, assina tokens fictícios e sobe o wrangler com
 * D1 local limpo e a configuração apontando para essa chave. É o mesmo
 * código do Worker que será publicado; nenhum atalho de identidade.
 */
import { spawn, execFileSync } from "node:child_process";
import { generateKeyPairSync, createHash } from "node:crypto";
import { createServer } from "node:http";
import { rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);
const PORTA_CHAVES = 3101;

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" });
const kid = "chave-e2e";

createServer((request, response) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ keys: [{ kid, kty: "RSA", n: jwk.n, e: jwk.e }] }));
}).listen(PORTA_CHAVES, "127.0.0.1");

// Sessões de teste equivalentes às criadas depois do TOTP: o login do
// Access não contorna a verificação em duas etapas.
const EQUIPE_E2E = [
  ["admin", "admin@exemplo.test", "administrador"],
  ["diretora", "diretora@exemplo.test", "diretora"],
  ["comercial", "comercial@exemplo.test", "comercial"],
  ["comercial2", "comercial2@exemplo.test", "comercial"],
  ["procurement", "procurement@exemplo.test", "procurement"],
  ["processos", "processos@exemplo.test", "processos"],
  ["estagiaria", "estagiaria@exemplo.test", "estagiaria"],
  ["naoAdmin1280", "nao-admin-1280@exemplo.test", "comercial"],
  ["naoAdmin390", "nao-admin-390@exemplo.test", "comercial"],
];
const cookieE2e = (nome) => `virtusolis_sessao=sessao-e2e-${nome}`;
writeFileSync(
  resolve(root, "tests/e2e/.identidade-e2e.json"),
  JSON.stringify({
    ...Object.fromEntries(EQUIPE_E2E.map(([nome]) => [nome, cookieE2e(nome)])),
    semCadastro: "virtusolis_sessao=inexistente",
  }),
);

const estado = resolve(root, ".wrangler/e2e-state");
rmSync(estado, { recursive: true, force: true });
const ambiente = { ...process.env, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
execFileSync(
  resolve(root, "node_modules/.bin/wrangler"),
  ["d1", "migrations", "apply", "virtusolis", "--local", "-y", "--persist-to", estado],
  { cwd: root, stdio: "inherit", env: ambiente },
);
{
  const agora = new Date().toISOString();
  const expira = new Date(Date.now() + 4 * 3600_000).toISOString();
  const comandos = EQUIPE_E2E.flatMap(([nome, email, papel]) => [
    `INSERT INTO pessoas (id, email, nome, papel, ativo, criado_em, atualizado_em, totp_ativado_em) VALUES ('e2e-${nome}', '${email}', 'Pessoa ${nome}', '${papel}', 1, '${agora}', '${agora}', '${agora}')`,
    `INSERT INTO sessoes (token_hash, pessoa_id, expira_em, criado_em) VALUES ('${createHash("sha256").update(`sessao-e2e-${nome}`).digest("base64url")}', 'e2e-${nome}', '${expira}', '${agora}')`,
  ]).join("; ");
  execFileSync(
    resolve(root, "node_modules/.bin/wrangler"),
    ["d1", "execute", "virtusolis", "--local", "--persist-to", estado, "--command", comandos],
    { cwd: root, stdio: "inherit", env: ambiente },
  );
}

const wrangler = spawn(
  resolve(root, "node_modules/.bin/wrangler"),
  [
    "dev",
    // No wrangler 4, o binding AI sempre acessa a Cloudflare real
    // mesmo com --local: "may incur usage charges even in local dev".
    // A entrada de teste injeta um AI simulado no lugar do binding
    // real; é isso, não o --local, que impede a chamada real.
    "tests/e2e/worker-e2e.ts",
    "--local",
    "--port", "3100",
    "--ip", "127.0.0.1",
    "--persist-to", estado,
    "--var", `ACCESS_TEAM_DOMAIN:${EQUIPE}`,
    "--var", `ACCESS_AUD:${AUD}`,
    "--var", "PRIMEIRO_ADMIN_EMAIL:admin@exemplo.test",
    "--var", "TOTP_CHAVE_CIFRAGEM:chave-e2e-totp-com-mais-de-32-caracteres",
    "--var", `ACCESS_CERTS_URL:http://127.0.0.1:${PORTA_CHAVES}/certs`,
  ],
  { cwd: root, stdio: "inherit", env: ambiente },
);
wrangler.on("exit", (codigo) => process.exit(codigo ?? 1));
process.on("SIGTERM", () => wrangler.kill("SIGTERM"));
process.on("SIGINT", () => wrangler.kill("SIGINT"));
